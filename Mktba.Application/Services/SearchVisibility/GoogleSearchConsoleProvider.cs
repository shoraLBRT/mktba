using System.Globalization;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Domain.Entities;

namespace Mktba.Application.Services.SearchVisibility;

/// <summary>
/// Google Search Console API (N-10, #152) as a service account: a JWT signed with the account's key
/// (RS256, scope <see cref="GoogleSearchConsoleOptions.Scope"/>) is exchanged for an access token at
/// the OAuth token endpoint (cached until shortly before it expires), then a day is three
/// <c>searchAnalytics.query</c> calls — no dimension (totals), <c>query</c>, <c>page</c>. Only used
/// when <see cref="GoogleSearchConsoleOptions.IsConfigured"/>; tests run it against a scripted handler.
/// The key is read when a JWT is needed and is never logged.
/// </summary>
public sealed class GoogleSearchConsoleProvider : ISearchVisibilityProvider
{
    public const string HttpClientName = "search-visibility-google";

    private static readonly TimeSpan TokenLifetime = TimeSpan.FromHours(1);
    private static readonly TimeSpan TokenRefreshMargin = TimeSpan.FromMinutes(5);

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly GoogleSearchConsoleOptions _options;
    private readonly TimeProvider _timeProvider;
    private readonly SemaphoreSlim _tokenLock = new(1, 1);

    private string? _accessToken;
    private DateTimeOffset _accessTokenExpiresAt;

    public GoogleSearchConsoleProvider(IHttpClientFactory httpClientFactory, IOptions<SearchVisibilityOptions> options, TimeProvider timeProvider)
    {
        _httpClientFactory = httpClientFactory;
        _options = options.Value.Google;
        _timeProvider = timeProvider;
    }

    public SearchEngine Engine => SearchEngine.Google;

    public bool IsConfigured => _options.IsConfigured;

    public bool IsDemo => false;

    public async Task<SearchVisibilityDayData> FetchDayAsync(DateOnly day, int maxRows, CancellationToken cancellationToken)
    {
        if (!IsConfigured)
        {
            throw new SearchVisibilityProviderException("Google Search Console is not configured.");
        }

        var token = await GetAccessTokenAsync(cancellationToken);
        var totals = await QueryAsync(token, day, null, 1, cancellationToken);
        var queries = await QueryAsync(token, day, "query", maxRows, cancellationToken);
        var pages = await QueryAsync(token, day, "page", maxRows, cancellationToken);
        return new SearchVisibilityDayData(
            totals.FirstOrDefault() ?? new SearchVisibilityStat(string.Empty, 0, 0, null),
            queries,
            pages);
    }

    private async Task<List<SearchVisibilityStat>> QueryAsync(string token, DateOnly day, string? dimension, int rowLimit, CancellationToken cancellationToken)
    {
        var date = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var url = $"{_options.Endpoint.TrimEnd('/')}/webmasters/v3/sites/{Uri.EscapeDataString(_options.SiteUrl!.Trim())}/searchAnalytics/query";
        using var request = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = JsonContent.Create(new
            {
                startDate = date,
                endDate = date,
                dimensions = dimension is null ? Array.Empty<string>() : [dimension],
                rowLimit,
            }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var answer = await SendAsync(request, dimension ?? "totals", cancellationToken);

        var stats = new List<SearchVisibilityStat>();
        if (!answer.RootElement.TryGetProperty("rows", out var rows) || rows.ValueKind != JsonValueKind.Array)
        {
            return stats;
        }

        foreach (var row in rows.EnumerateArray())
        {
            var key = row.TryGetProperty("keys", out var keys) && keys.ValueKind == JsonValueKind.Array && keys.GetArrayLength() > 0
                ? keys[0].GetString() ?? string.Empty
                : string.Empty;
            if (dimension is not null && key.Length == 0)
            {
                continue;
            }

            stats.Add(new SearchVisibilityStat(
                key,
                (long)Math.Round(Number(row, "impressions") ?? 0),
                (long)Math.Round(Number(row, "clicks") ?? 0),
                Number(row, "position")));
        }

        return stats;
    }

    private async Task<string> GetAccessTokenAsync(CancellationToken cancellationToken)
    {
        await _tokenLock.WaitAsync(cancellationToken);
        try
        {
            var now = _timeProvider.GetUtcNow();
            if (_accessToken is not null && now < _accessTokenExpiresAt - TokenRefreshMargin)
            {
                return _accessToken;
            }

            using var request = new HttpRequestMessage(HttpMethod.Post, _options.TokenEndpoint)
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "urn:ietf:params:oauth:grant-type:jwt-bearer",
                    ["assertion"] = CreateJwt(now),
                }),
            };
            using var answer = await SendAsync(request, "token", cancellationToken);
            if (!answer.RootElement.TryGetProperty("access_token", out var accessToken) || accessToken.GetString() is not { Length: > 0 } token)
            {
                throw new SearchVisibilityProviderException("Google's token endpoint gave no access token.");
            }

            var expiresIn = Number(answer.RootElement, "expires_in") is { } seconds ? TimeSpan.FromSeconds(seconds) : TokenLifetime;
            _accessToken = token;
            _accessTokenExpiresAt = now + expiresIn;
            return token;
        }
        finally
        {
            _tokenLock.Release();
        }
    }

    /// <summary>The service account's assertion (RS256): valid for an hour from now, for the token endpoint.</summary>
    private string CreateJwt(DateTimeOffset now)
    {
        try
        {
            using var rsa = RSA.Create();
            rsa.ImportFromPem(_options.PrivateKey!.Replace("\\n", "\n", StringComparison.Ordinal));
            var header = Base64Url(Encoding.UTF8.GetBytes("""{"alg":"RS256","typ":"JWT"}"""));
            var payload = Base64Url(JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object>
            {
                ["iss"] = _options.ClientEmail!.Trim(),
                ["scope"] = GoogleSearchConsoleOptions.Scope,
                ["aud"] = _options.TokenEndpoint,
                ["iat"] = now.ToUnixTimeSeconds(),
                ["exp"] = (now + TokenLifetime).ToUnixTimeSeconds(),
            }));
            var signature = rsa.SignData(Encoding.ASCII.GetBytes($"{header}.{payload}"), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            return $"{header}.{payload}.{Base64Url(signature)}";
        }
        catch (Exception exception) when (exception is ArgumentException or CryptographicException)
        {
            // Only the type: the message could quote a fragment of the key.
            throw new SearchVisibilityProviderException($"The Google service account key could not be read ({exception.GetType().Name}).");
        }
    }

    private static string Base64Url(byte[] bytes)
        => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static double? Number(JsonElement element, string name)
        => element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number ? value.GetDouble() : null;

    private async Task<JsonDocument> SendAsync(HttpRequestMessage request, string action, CancellationToken cancellationToken)
    {
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        try
        {
            var client = _httpClientFactory.CreateClient(HttpClientName);
            using var response = await client.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                // The status only: the body may echo the request.
                throw new SearchVisibilityProviderException($"Google answered {(int)response.StatusCode} to the {action} request.");
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            return await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            throw new SearchVisibilityProviderException($"Google Search Console could not be read ({action}: {exception.GetType().Name}).", exception);
        }
    }
}
