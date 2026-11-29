using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services.SearchVisibility;

/// <summary>What one import run did.</summary>
/// <param name="DaysImported">Engine-days fetched and stored.</param>
/// <param name="FailedEngines">Engines whose import stopped on an error (the next run tries again).</param>
/// <param name="DaysRemoved">Engine-days removed past the retention.</param>
public sealed record SearchVisibilityImportRun(int DaysImported, IReadOnlyList<SearchEngine> FailedEngines, int DaysRemoved);

/// <summary>
/// The daily import of search visibility (N-10, #152), run by <c>SearchVisibilityImportWorker</c>.
/// For each connected engine it fetches, oldest first, every day of the last
/// <see cref="SearchVisibilityOptions.BackfillDays"/> (ending <see cref="SearchVisibilityOptions.LagDays"/>
/// before today, UTC) not imported yet, plus the newest <see cref="SearchVisibilityOptions.RefreshDays"/>
/// again (the engines revise them). A day is replaced as a whole, so re-running is idempotent. A
/// page's URL is reduced to its decoded path and matched to the article at that path (current or
/// old slug). An engine that fails stops for this run, the others go on. Rows older than
/// <see cref="SearchVisibilityOptions.RetentionDays"/> are removed.
/// </summary>
public sealed class SearchVisibilityImportService
{
    private readonly IEnumerable<ISearchVisibilityProvider> _providers;
    private readonly SearchVisibilityRepository _repository;
    private readonly TimeProvider _clock;
    private readonly SearchVisibilityOptions _options;
    private readonly ILogger<SearchVisibilityImportService> _logger;

    public SearchVisibilityImportService(
        IEnumerable<ISearchVisibilityProvider> providers,
        SearchVisibilityRepository repository,
        TimeProvider clock,
        IOptions<SearchVisibilityOptions> options,
        ILogger<SearchVisibilityImportService> logger)
    {
        _providers = providers;
        _repository = repository;
        _clock = clock;
        _options = options.Value;
        _logger = logger;
    }

    public async Task<SearchVisibilityImportRun> RunAsync(CancellationToken cancellationToken = default)
    {
        var today = DateOnly.FromDateTime(_clock.GetUtcNow().UtcDateTime);
        var last = today.AddDays(-_options.Lag);
        var first = last.AddDays(1 - _options.Backfill);
        var refreshFrom = last.AddDays(1 - _options.Refresh);

        Dictionary<string, int>? articlePaths = null;
        var imported = 0;
        var failed = new List<SearchEngine>();
        foreach (var provider in _providers.Where(p => p.IsConfigured))
        {
            var done = await _repository.GetImportedDaysAsync(provider.Engine, first, last, cancellationToken);
            for (var day = first; day <= last; day = day.AddDays(1))
            {
                if (day < refreshFrom && done.Contains(day))
                {
                    continue;
                }

                SearchVisibilityDayData data;
                try
                {
                    data = await provider.FetchDayAsync(day, _options.MaxRows, cancellationToken);
                }
                catch (SearchVisibilityProviderException exception)
                {
                    _logger.LogWarning("Search visibility import of {Engine} stopped at {Day}: {Reason}", provider.Engine, day, exception.Message);
                    failed.Add(provider.Engine);
                    break;
                }

                articlePaths ??= await _repository.GetArticlePathsAsync(cancellationToken);
                await _repository.ReplaceDayAsync(DayOf(provider.Engine, day, data), RowsOf(provider.Engine, day, data, articlePaths), cancellationToken);
                imported++;
            }
        }

        var removed = _options.RetentionDays > 0
            ? await _repository.DeleteBeforeAsync(today.AddDays(-_options.RetentionDays), cancellationToken)
            : 0;
        return new SearchVisibilityImportRun(imported, failed, removed);
    }

    /// <summary>
    /// The site path of a page as an engine names it: an absolute http(s) URL loses its host, query
    /// and fragment; percent-escapes are decoded; a trailing slash is dropped (but <c>/</c> stays).
    /// </summary>
    public static string PathOf(string page)
    {
        var path = Uri.TryCreate(page, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp)
            ? uri.AbsolutePath
            : page.Split('?', '#')[0];
        path = Uri.UnescapeDataString(path).Trim();
        if (!path.StartsWith('/'))
        {
            path = "/" + path;
        }

        var trimmed = path.TrimEnd('/');
        return trimmed.Length == 0 ? "/" : trimmed;
    }

    private SearchVisibilityDay DayOf(SearchEngine engine, DateOnly day, SearchVisibilityDayData data) => new()
    {
        Engine = engine,
        Day = day,
        Impressions = Math.Max(0, data.Totals.Impressions),
        Clicks = Math.Max(0, data.Totals.Clicks),
        Position = data.Totals.Position,
        ImportedAtUtc = _clock.GetUtcNow().UtcDateTime,
    };

    private static List<SearchVisibilityRow> RowsOf(SearchEngine engine, DateOnly day, SearchVisibilityDayData data, Dictionary<string, int> articlePaths)
    {
        var rows = new List<SearchVisibilityRow>();
        // An engine may name the same phrase or path twice (case, a trailing slash): one row each, summed.
        foreach (var group in data.Queries.GroupBy(q => Cut(q.Text.Trim().ToLowerInvariant())).Where(g => g.Key.Length > 0))
        {
            rows.Add(Row(engine, day, SearchVisibilityRowKind.Query, group.Key, null, group.ToList()));
        }

        foreach (var group in data.Pages.GroupBy(p => Cut(PathOf(p.Text))))
        {
            rows.Add(Row(engine, day, SearchVisibilityRowKind.Page, group.Key, articlePaths.TryGetValue(group.Key, out var id) ? id : null, group.ToList()));
        }

        return rows;
    }

    private static SearchVisibilityRow Row(SearchEngine engine, DateOnly day, SearchVisibilityRowKind kind, string text, int? articleId, List<SearchVisibilityStat> stats)
    {
        var impressions = stats.Sum(s => Math.Max(0, s.Impressions));
        var weighted = stats.Where(s => s.Position is not null).ToList();
        var weight = weighted.Sum(s => Math.Max(0, s.Impressions));
        double? position = weighted.Count == 0 ? null
            : weight > 0 ? weighted.Sum(s => s.Position!.Value * Math.Max(0, s.Impressions)) / weight
            : weighted.Average(s => s.Position!.Value);
        return new SearchVisibilityRow
        {
            Engine = engine,
            Day = day,
            Kind = kind,
            Text = text,
            ArticleId = articleId,
            Impressions = (int)Math.Min(int.MaxValue, impressions),
            Clicks = (int)Math.Min(int.MaxValue, stats.Sum(s => Math.Max(0, s.Clicks))),
            Position = position,
        };
    }

    private static string Cut(string text) => text.Length <= SearchVisibilityRow.TextMaxLength ? text : text[..SearchVisibilityRow.TextMaxLength];
}
