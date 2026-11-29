using System.Globalization;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Domain.Entities;

namespace Mktba.Application.Services.SearchVisibility;

/// <summary>
/// Yandex Webmaster API v4 (N-10, #152), with <c>Authorization: OAuth &lt;token&gt;</c>. A day is three
/// reads: the site's totals (<c>search-queries/all/history</c>), the popular queries
/// (<c>search-queries/popular</c>, 500 a page) and the pages (<c>query-analytics/list</c> by URL,
/// whose per-date statistics are filtered to the day). Only used when
/// <see cref="YandexWebmasterOptions.IsConfigured"/>; tests run it against a scripted handler.
/// </summary>
public sealed class YandexWebmasterProvider : ISearchVisibilityProvider
{
    public const string HttpClientName = "search-visibility-yandex";

    private const int PageSize = 500;
    private const string Indicators = "query_indicator=TOTAL_SHOWS&query_indicator=TOTAL_CLICKS&query_indicator=AVG_SHOW_POSITION";

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly YandexWebmasterOptions _options;

    public YandexWebmasterProvider(IHttpClientFactory httpClientFactory, IOptions<SearchVisibilityOptions> options)
    {
        _httpClientFactory = httpClientFactory;
        _options = options.Value.Yandex;
    }

    public SearchEngine Engine => SearchEngine.Yandex;

    public bool IsConfigured => _options.IsConfigured;

    public bool IsDemo => false;

    private string HostPath =>
        $"{_options.Endpoint.TrimEnd('/')}/v4/user/{Uri.EscapeDataString(_options.UserId!.Trim())}/hosts/{Uri.EscapeDataString(_options.HostId!.Trim())}";

    public async Task<SearchVisibilityDayData> FetchDayAsync(DateOnly day, int maxRows, CancellationToken cancellationToken)
    {
        if (!IsConfigured)
        {
            throw new SearchVisibilityProviderException("Yandex Webmaster is not configured.");
        }

        var date = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var range = $"date_from={date}&date_to={date}";

        using var history = await SendAsync(HttpMethod.Get, $"{HostPath}/search-queries/all/history?{Indicators}&{range}", null, "history", cancellationToken);
        var totals = new SearchVisibilityStat(
            string.Empty,
            (long)Math.Round(HistoryValue(history, "TOTAL_SHOWS", date) ?? 0),
            (long)Math.Round(HistoryValue(history, "TOTAL_CLICKS", date) ?? 0),
            HistoryValue(history, "AVG_SHOW_POSITION", date));

        var queries = new List<SearchVisibilityStat>();
        for (var offset = 0; queries.Count < maxRows; offset += PageSize)
        {
            var limit = Math.Min(PageSize, maxRows - queries.Count);
            using var page = await SendAsync(
                HttpMethod.Get,
                $"{HostPath}/search-queries/popular?order_by=TOTAL_SHOWS&{Indicators}&{range}&offset={offset}&limit={limit}",
                null,
                "popular queries",
                cancellationToken);
            var before = queries.Count;
            if (page.RootElement.TryGetProperty("queries", out var items) && items.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in items.EnumerateArray())
                {
                    var text = item.TryGetProperty("query_text", out var queryText) ? queryText.GetString() : null;
                    if (string.IsNullOrWhiteSpace(text) || !item.TryGetProperty("indicators", out var indicators))
                    {
                        continue;
                    }

                    queries.Add(new SearchVisibilityStat(
                        text,
                        (long)Math.Round(Number(indicators, "TOTAL_SHOWS") ?? 0),
                        (long)Math.Round(Number(indicators, "TOTAL_CLICKS") ?? 0),
                        Number(indicators, "AVG_SHOW_POSITION")));
                }
            }

            if (queries.Count - before < limit)
            {
                break;
            }
        }

        var pages = new List<SearchVisibilityStat>();
        for (var offset = 0; pages.Count < maxRows; offset += PageSize)
        {
            var limit = Math.Min(PageSize, maxRows - pages.Count);
            using var list = await SendAsync(
                HttpMethod.Post,
                $"{HostPath}/query-analytics/list",
                new { offset, limit, device_type_indicator = "ALL", text_indicator = "URL" },
                "query analytics",
                cancellationToken);
            if (!list.RootElement.TryGetProperty("text_indicator_to_statistics", out var items) || items.ValueKind != JsonValueKind.Array)
            {
                break;
            }

            var received = 0;
            foreach (var item in items.EnumerateArray())
            {
                received++;
                if (PageOf(item, date) is { } stat)
                {
                    pages.Add(stat);
                }
            }

            if (received < limit)
            {
                break;
            }
        }

        return new SearchVisibilityDayData(totals, queries, pages);
    }

    /// <summary>One URL of <c>query-analytics/list</c> on <paramref name="date"/>; null when it was not shown that day.</summary>
    private static SearchVisibilityStat? PageOf(JsonElement item, string date)
    {
        if (!item.TryGetProperty("text_indicator", out var indicator)
            || !indicator.TryGetProperty("value", out var value)
            || value.GetString() is not { Length: > 0 } url
            || !item.TryGetProperty("statistics", out var statistics)
            || statistics.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        double? impressions = null, clicks = null, position = null;
        foreach (var statistic in statistics.EnumerateArray())
        {
            if (!statistic.TryGetProperty("date", out var statisticDate) || !(statisticDate.GetString() ?? string.Empty).StartsWith(date, StringComparison.Ordinal))
            {
                continue;
            }

            var number = Number(statistic, "value");
            switch (statistic.TryGetProperty("field", out var field) ? field.GetString() : null)
            {
                case "IMPRESSIONS": impressions = number; break;
                case "CLICKS": clicks = number; break;
                case "POSITION": position = number; break;
            }
        }

        return impressions is > 0 || clicks is > 0
            ? new SearchVisibilityStat(url, (long)Math.Round(impressions ?? 0), (long)Math.Round(clicks ?? 0), position)
            : null;
    }

    /// <summary>The value of <paramref name="indicator"/> on <paramref name="date"/> in a history answer (dates carry a time and offset).</summary>
    private static double? HistoryValue(JsonDocument history, string indicator, string date)
    {
        if (!history.RootElement.TryGetProperty("indicators", out var indicators)
            || !indicators.TryGetProperty(indicator, out var points)
            || points.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        foreach (var point in points.EnumerateArray())
        {
            if (point.TryGetProperty("date", out var pointDate) && (pointDate.GetString() ?? string.Empty).StartsWith(date, StringComparison.Ordinal))
            {
                return Number(point, "value");
            }
        }

        return null;
    }

    private static double? Number(JsonElement element, string name)
        => element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number ? value.GetDouble() : null;

    private async Task<JsonDocument> SendAsync(HttpMethod method, string url, object? body, string action, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("OAuth", _options.OAuthToken!.Trim());
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        try
        {
            var client = _httpClientFactory.CreateClient(HttpClientName);
            using var response = await client.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                // The status only: the body may echo the request.
                throw new SearchVisibilityProviderException($"Yandex Webmaster answered {(int)response.StatusCode} to the {action} request.");
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            return await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            throw new SearchVisibilityProviderException($"Yandex Webmaster could not be read ({action}: {exception.GetType().Name}).", exception);
        }
    }
}
