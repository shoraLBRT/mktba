using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services.SearchVisibility;
using Mktba.Domain.Entities;

namespace Mktba.Application.Tests;

/// <summary>
/// N-10 (#152): the Yandex Webmaster and Google Search Console clients against a scripted
/// <see cref="HttpMessageHandler"/> (and a key generated here). Nothing in these tests leaves the process.
/// </summary>
public sealed class SearchVisibilityProviderTests : IDisposable
{
    private const string YandexToken = "y0_test_oauth_token";
    private static readonly DateOnly Day = new(2026, 11, 18);
    private static readonly DateTime Now = new(2026, 11, 20, 4, 0, 0, DateTimeKind.Utc);

    private readonly RSA _key = RSA.Create(2048);
    private readonly ScriptedHandler _handler = new();

    public void Dispose() => _key.Dispose();

    [Fact]
    public async Task Yandex_FetchDayAsync_ReadsTheTotalsThePopularQueriesAndThePagesOfTheDay()
    {
        _handler.Enqueue(HttpStatusCode.OK, """
            {"indicators":{"TOTAL_SHOWS":[{"date":"2026-11-18T00:00:00.000+03:00","value":1200.0}],
                           "TOTAL_CLICKS":[{"date":"2026-11-18T00:00:00.000+03:00","value":60.0}],
                           "AVG_SHOW_POSITION":[{"date":"2026-11-18T00:00:00.000+03:00","value":7.25}]}}
            """);
        _handler.Enqueue(HttpStatusCode.OK, """
            {"queries":[{"query_id":"1","query_text":"намаз в пути","indicators":{"TOTAL_SHOWS":300.0,"TOTAL_CLICKS":20.0,"AVG_SHOW_POSITION":3.5}},
                        {"query_id":"2","query_text":"закят","indicators":{"TOTAL_SHOWS":100.0,"TOTAL_CLICKS":0.0}}],
             "date_from":"2026-11-18","date_to":"2026-11-18","count":2}
            """);
        _handler.Enqueue(HttpStatusCode.OK, """
            {"count":2,"text_indicator_to_statistics":[
              {"text_indicator":{"type":"URL","value":"https://mktba.ru/namaz"},
               "statistics":[{"date":"2026-11-17","field":"IMPRESSIONS","value":999.0},
                             {"date":"2026-11-18","field":"IMPRESSIONS","value":80.0},
                             {"date":"2026-11-18","field":"CLICKS","value":8.0},
                             {"date":"2026-11-18","field":"POSITION","value":2.5}]},
              {"text_indicator":{"type":"URL","value":"https://mktba.ru/old"},
               "statistics":[{"date":"2026-11-17","field":"IMPRESSIONS","value":5.0}]}]}
            """);

        var data = await Yandex().FetchDayAsync(Day, 500, CancellationToken.None);

        data.Totals.Should().Be(new SearchVisibilityStat(string.Empty, 1200, 60, 7.25));
        data.Queries.Should().Equal(
            new SearchVisibilityStat("намаз в пути", 300, 20, 3.5),
            new SearchVisibilityStat("закят", 100, 0, null));
        data.Pages.Should().Equal(new SearchVisibilityStat("https://mktba.ru/namaz", 80, 8, 2.5));

        _handler.Requests.Select(r => $"{r.Method} {r.Path}").Should().Equal(
            "GET /v4/user/42/hosts/https:mktba.ru:443/search-queries/all/history",
            "GET /v4/user/42/hosts/https:mktba.ru:443/search-queries/popular",
            "POST /v4/user/42/hosts/https:mktba.ru:443/query-analytics/list");
        _handler.Requests.Should().AllSatisfy(r => r.Authorization.Should().Be("OAuth " + YandexToken));
        _handler.Requests[0].Query.Should().Contain("date_from=2026-11-18").And.Contain("date_to=2026-11-18").And.Contain("query_indicator=TOTAL_SHOWS");
        _handler.Requests[1].Query.Should().Contain("order_by=TOTAL_SHOWS").And.Contain("limit=500").And.Contain("offset=0");
        using var body = JsonDocument.Parse(_handler.Requests[2].Body!);
        body.RootElement.GetProperty("text_indicator").GetString().Should().Be("URL");
        body.RootElement.GetProperty("limit").GetInt32().Should().Be(500);
    }

    [Fact]
    public async Task Yandex_FetchDayAsync_GivenARefusal_ThrowsWithTheStatusButNotTheToken()
    {
        _handler.Enqueue(HttpStatusCode.Unauthorized, """{"error_code":"INVALID_OAUTH_TOKEN","error_message":"y0_test_oauth_token is invalid"}""");

        var act = () => Yandex().FetchDayAsync(Day, 500, CancellationToken.None);

        var thrown = await act.Should().ThrowAsync<SearchVisibilityProviderException>();
        thrown.Which.Message.Should().Contain("401").And.NotContain(YandexToken);
    }

    [Fact]
    public void Yandex_IsConfigured_OnlyWithTokenUserAndHost()
    {
        Yandex().IsConfigured.Should().BeTrue();
        new YandexWebmasterProvider(new Factory(_handler), Options.Create(new SearchVisibilityOptions())).IsConfigured.Should().BeFalse();
        new YandexWebmasterOptions { OAuthToken = "t", UserId = "1" }.IsConfigured.Should().BeFalse();
    }

    [Fact]
    public async Task Google_FetchDayAsync_SignsAServiceAccountJwtThenQueriesTotalsQueriesAndPages()
    {
        ScriptGoogleDay();

        var provider = Google();
        var data = await provider.FetchDayAsync(Day, 250, CancellationToken.None);

        data.Totals.Should().Be(new SearchVisibilityStat(string.Empty, 900, 45, 6.5));
        data.Queries.Should().Equal(new SearchVisibilityStat("намаз", 120, 12, 2.25));
        data.Pages.Should().Equal(new SearchVisibilityStat("https://mktba.ru/namaz", 300, 30, 3.0));

        _handler.Requests.Select(r => $"{r.Method} {r.Host}{r.Path}").Should().Equal(
            "POST oauth2.googleapis.test/token",
            "POST searchconsole.googleapis.test/webmasters/v3/sites/sc-domain:mktba.ru/searchAnalytics/query",
            "POST searchconsole.googleapis.test/webmasters/v3/sites/sc-domain:mktba.ru/searchAnalytics/query",
            "POST searchconsole.googleapis.test/webmasters/v3/sites/sc-domain:mktba.ru/searchAnalytics/query");

        var form = _handler.Requests[0].Body!.Split('&').Select(p => p.Split('=')).ToDictionary(p => p[0], p => Uri.UnescapeDataString(p[1]));
        form["grant_type"].Should().Be("urn:ietf:params:oauth:grant-type:jwt-bearer");
        var parts = form["assertion"].Split('.');
        _key.VerifyData(Encoding.ASCII.GetBytes($"{parts[0]}.{parts[1]}"), FromBase64Url(parts[2]), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1)
            .Should().BeTrue();
        using var claims = JsonDocument.Parse(FromBase64Url(parts[1]));
        claims.RootElement.GetProperty("iss").GetString().Should().Be("importer@mktba.iam.gserviceaccount.com");
        claims.RootElement.GetProperty("scope").GetString().Should().Be(GoogleSearchConsoleOptions.Scope);
        claims.RootElement.GetProperty("aud").GetString().Should().Be("https://oauth2.googleapis.test/token");
        claims.RootElement.GetProperty("exp").GetInt64().Should().Be(new DateTimeOffset(Now).AddHours(1).ToUnixTimeSeconds());

        _handler.Requests.Skip(1).Should().AllSatisfy(r => r.Authorization.Should().Be("Bearer ya29.test"));
        var dimensions = _handler.Requests.Skip(1).Select(r =>
        {
            using var body = JsonDocument.Parse(r.Body!);
            body.RootElement.GetProperty("startDate").GetString().Should().Be("2026-11-18");
            body.RootElement.GetProperty("endDate").GetString().Should().Be("2026-11-18");
            return string.Join(",", body.RootElement.GetProperty("dimensions").EnumerateArray().Select(d => d.GetString()));
        });
        dimensions.Should().Equal("", "query", "page");

        // The access token is kept for the next day.
        ScriptGoogleDay(withToken: false);
        await provider.FetchDayAsync(Day.AddDays(-1), 250, CancellationToken.None);
        _handler.Requests.Should().HaveCount(7);
    }

    [Fact]
    public async Task Google_FetchDayAsync_GivenABrokenKey_ThrowsWithoutQuotingIt()
    {
        var options = GoogleOptions();
        options.Google.PrivateKey = "-----BEGIN PRIVATE KEY-----\\nnot-a-key\\n-----END PRIVATE KEY-----";

        var act = () => new GoogleSearchConsoleProvider(new Factory(_handler), Options.Create(options), new FeedbackTests.FakeClock(Now))
            .FetchDayAsync(Day, 10, CancellationToken.None);

        var thrown = await act.Should().ThrowAsync<SearchVisibilityProviderException>();
        thrown.Which.Message.Should().NotContain("not-a-key");
        _handler.Requests.Should().BeEmpty();
    }

    private void ScriptGoogleDay(bool withToken = true)
    {
        if (withToken)
        {
            _handler.Enqueue(HttpStatusCode.OK, """{"access_token":"ya29.test","expires_in":3599,"token_type":"Bearer"}""");
        }

        _handler.Enqueue(HttpStatusCode.OK, """{"rows":[{"clicks":45,"impressions":900,"ctr":0.05,"position":6.5}],"responseAggregationType":"byProperty"}""");
        _handler.Enqueue(HttpStatusCode.OK, """{"rows":[{"keys":["намаз"],"clicks":12,"impressions":120,"ctr":0.1,"position":2.25}]}""");
        _handler.Enqueue(HttpStatusCode.OK, """{"rows":[{"keys":["https://mktba.ru/namaz"],"clicks":30,"impressions":300,"ctr":0.1,"position":3.0}]}""");
    }

    private YandexWebmasterProvider Yandex() => new(
        new Factory(_handler),
        Options.Create(new SearchVisibilityOptions
        {
            Yandex = new YandexWebmasterOptions
            {
                OAuthToken = YandexToken,
                UserId = "42",
                HostId = "https:mktba.ru:443",
                Endpoint = "https://api.webmaster.yandex.test",
            },
        }));

    private GoogleSearchConsoleProvider Google()
        => new(new Factory(_handler), Options.Create(GoogleOptions()), new FeedbackTests.FakeClock(Now));

    private SearchVisibilityOptions GoogleOptions() => new()
    {
        Google = new GoogleSearchConsoleOptions
        {
            SiteUrl = "sc-domain:mktba.ru",
            ClientEmail = "importer@mktba.iam.gserviceaccount.com",
            PrivateKey = _key.ExportPkcs8PrivateKeyPem().Replace("\n", "\\n", StringComparison.Ordinal),
            TokenEndpoint = "https://oauth2.googleapis.test/token",
            Endpoint = "https://searchconsole.googleapis.test",
        },
    };

    private static byte[] FromBase64Url(string value)
    {
        var padded = value.Replace('-', '+').Replace('_', '/');
        return Convert.FromBase64String(padded.PadRight(padded.Length + (4 - padded.Length % 4) % 4, '='));
    }

    private sealed record SentRequest(string Method, string Host, string Path, string Query, string? Authorization, string? Body);

    private sealed class Factory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    private sealed class ScriptedHandler : HttpMessageHandler
    {
        private readonly Queue<(HttpStatusCode Status, string Body)> _responses = new();

        public List<SentRequest> Requests { get; } = [];

        public void Enqueue(HttpStatusCode status, string body) => _responses.Enqueue((status, body));

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var uri = request.RequestUri!;
            uri.Host.Should().EndWith(".test");
            Requests.Add(new SentRequest(
                request.Method.Method,
                uri.Host,
                Uri.UnescapeDataString(uri.AbsolutePath),
                Uri.UnescapeDataString(uri.Query),
                request.Headers.Authorization?.ToString(),
                request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken)));
            if (_responses.Count == 0)
            {
                throw new InvalidOperationException($"Unexpected request: {request.Method} {uri}");
            }

            var (status, body) = _responses.Dequeue();
            return new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }
}
