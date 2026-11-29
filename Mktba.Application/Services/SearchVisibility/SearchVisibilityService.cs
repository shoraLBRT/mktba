using Mktba.Application.DTOs;
using Mktba.Application.Services.Analytics;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services.SearchVisibility;

/// <summary>
/// The search visibility of the admin dashboard and of an article's statistics (N-10, #152): what
/// the daily import (<see cref="SearchVisibilityImportService"/>) stored, summed over a period. Every
/// engine is listed, connected or not, so the dashboard can say which one still needs credentials.
/// </summary>
public sealed class SearchVisibilityService
{
    public const int DefaultDays = SiteAnalyticsService.DefaultDays;
    public const int TopCount = 20;

    private static readonly SearchEngine[] Engines = [SearchEngine.Yandex, SearchEngine.Google];

    private readonly SearchVisibilityRepository _repository;
    private readonly AnalyticsSummaryRepository _summaries;
    private readonly IEnumerable<ISearchVisibilityProvider> _providers;

    public SearchVisibilityService(SearchVisibilityRepository repository, AnalyticsSummaryRepository summaries, IEnumerable<ISearchVisibilityProvider> providers)
    {
        _repository = repository;
        _summaries = summaries;
        _providers = providers;
    }

    public async Task<SearchVisibilityDto> GetAsync(AnalyticsPeriod period, CancellationToken cancellationToken = default)
    {
        var (from, to) = period;
        var previous = period.Previous;
        var days = await _repository.GetDaysAsync(previous.From, to, cancellationToken);
        var latest = await _repository.GetLatestDaysAsync(cancellationToken);

        var engines = new List<SearchEngineVisibilityDto>();
        foreach (var engine in Engines)
        {
            var (connected, demo) = Status(engine);
            var queries = await _repository.GetTopAsync(engine, SearchVisibilityRowKind.Query, from, to, TopCount, cancellationToken);
            var pages = await _repository.GetTopAsync(engine, SearchVisibilityRowKind.Page, from, to, TopCount, cancellationToken);
            var titles = await _summaries.GetArticleNamesAsync(pages.Where(p => p.ArticleId is not null).Select(p => p.ArticleId!.Value).ToList(), cancellationToken);
            latest.TryGetValue(engine, out var last);

            engines.Add(new SearchEngineVisibilityDto(
                engine,
                connected,
                demo,
                last?.Day,
                last?.ImportedAtUtc,
                TotalsOf(days.Where(d => d.Engine == engine && d.Day >= from && d.Day <= to)),
                new AnalyticsPreviousPeriodDto<SearchVisibilityTotalsDto>(
                    previous.From, previous.To, TotalsOf(days.Where(d => d.Engine == engine && d.Day >= previous.From && d.Day <= previous.To))),
                queries.Select(q => new SearchVisibilityQueryDto(q.Text, q.Impressions, q.Clicks, Ctr(q.Clicks, q.Impressions), q.Position)).ToList(),
                pages.Select(p => new SearchVisibilityPageDto(
                    p.Text,
                    p.ArticleId,
                    p.ArticleId is { } id && titles.TryGetValue(id, out var name) ? name.Title : null,
                    p.Impressions,
                    p.Clicks,
                    Ctr(p.Clicks, p.Impressions),
                    p.Position)).ToList()));
        }

        return new SearchVisibilityDto(period.Days, from, to, engines);
    }

    /// <summary>The pages of one article; whether it exists and who may read it is the endpoint's check.</summary>
    public async Task<ArticleSearchVisibilityDto> GetArticleAsync(int articleId, AnalyticsPeriod period, CancellationToken cancellationToken = default)
    {
        var (from, to) = period;
        var previous = period.Previous;
        var current = await _repository.GetArticleTotalsAsync(articleId, from, to, cancellationToken);
        var before = await _repository.GetArticleTotalsAsync(articleId, previous.From, previous.To, cancellationToken);

        var engines = Engines.Select(engine =>
        {
            var (connected, demo) = Status(engine);
            return new ArticleSearchEngineVisibilityDto(
                engine,
                connected,
                demo,
                TotalsOf(current.GetValueOrDefault(engine)),
                new AnalyticsPreviousPeriodDto<SearchVisibilityTotalsDto>(previous.From, previous.To, TotalsOf(before.GetValueOrDefault(engine))));
        }).ToList();
        return new ArticleSearchVisibilityDto(articleId, period.Days, from, to, engines);
    }

    private (bool Connected, bool Demo) Status(SearchEngine engine)
    {
        var provider = _providers.FirstOrDefault(p => p.Engine == engine && p.IsConfigured);
        return (provider is not null, provider?.IsDemo ?? false);
    }

    private static SearchVisibilityTotalsDto TotalsOf(IEnumerable<SearchVisibilityDay> days)
    {
        var list = days.ToList();
        var impressions = list.Sum(d => d.Impressions);
        var clicks = list.Sum(d => d.Clicks);
        var weighted = list.Where(d => d.Position is not null && d.Impressions > 0).ToList();
        var weight = weighted.Sum(d => d.Impressions);
        double? position = weight > 0 ? weighted.Sum(d => d.Position!.Value * d.Impressions) / weight : null;
        return new SearchVisibilityTotalsDto(impressions, clicks, Ctr(clicks, impressions), position);
    }

    private static SearchVisibilityTotalsDto TotalsOf(SearchVisibilityTotal? total)
        => total is null
            ? new SearchVisibilityTotalsDto(0, 0, null, null)
            : new SearchVisibilityTotalsDto(total.Impressions, total.Clicks, Ctr(total.Clicks, total.Impressions), total.Position);

    private static double? Ctr(long clicks, long impressions) => impressions > 0 ? (double)clicks / impressions : null;
}
