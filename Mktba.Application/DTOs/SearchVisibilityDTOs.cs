using Mktba.Domain.Entities;

namespace Mktba.Application.DTOs
{
    /// <summary>Impressions, clicks, click-through rate and average position over a period (N-10, #152).</summary>
    /// <param name="Ctr">Clicks per impression, 0 to 1; null without impressions.</param>
    /// <param name="Position">The average position in the results (1 = top), weighted by impressions; null when the engine gave none.</param>
    public record SearchVisibilityTotalsDto(long Impressions, long Clicks, double? Ctr, double? Position);

    /// <summary>A search phrase over the period.</summary>
    public record SearchVisibilityQueryDto(string Query, long Impressions, long Clicks, double? Ctr, double? Position);

    /// <summary>A page of the site over the period.</summary>
    /// <param name="Path">The page's path as the engine reported it, decoded.</param>
    /// <param name="ArticleId">The article at that path when it was imported; null for another page.</param>
    /// <param name="Title">The article's title now; null for another page or a deleted article.</param>
    public record SearchVisibilityPageDto(string Path, int? ArticleId, string? Title, long Impressions, long Clicks, double? Ctr, double? Position);

    /// <summary>One search engine over the period.</summary>
    /// <param name="Connected">The engine's credentials are set (or the demo data is on): it is imported every day.</param>
    /// <param name="Demo">The numbers are generated test data, not the engine's.</param>
    /// <param name="LastImportedDay">The newest day imported, if any (the engines publish a day late).</param>
    /// <param name="ImportedAtUtc">When the latest import of this engine ran; null when none did.</param>
    /// <param name="TopQueries">The twenty queries with the most impressions.</param>
    /// <param name="TopPages">The twenty pages with the most impressions.</param>
    public record SearchEngineVisibilityDto(
        SearchEngine Engine,
        bool Connected,
        bool Demo,
        DateOnly? LastImportedDay,
        DateTime? ImportedAtUtc,
        SearchVisibilityTotalsDto Totals,
        AnalyticsPreviousPeriodDto<SearchVisibilityTotalsDto> Previous,
        IReadOnlyList<SearchVisibilityQueryDto> TopQueries,
        IReadOnlyList<SearchVisibilityPageDto> TopPages);

    /// <summary>How the site shows in Yandex and Google search over the period (N-10, #152): one entry per engine, Yandex first.</summary>
    public record SearchVisibilityDto(int Days, DateOnly From, DateOnly To, IReadOnlyList<SearchEngineVisibilityDto> Engines);

    /// <summary>One engine's numbers for one article's pages.</summary>
    public record ArticleSearchEngineVisibilityDto(
        SearchEngine Engine,
        bool Connected,
        bool Demo,
        SearchVisibilityTotalsDto Totals,
        AnalyticsPreviousPeriodDto<SearchVisibilityTotalsDto> Previous);

    /// <summary>How one article shows in Yandex and Google search over the period (N-10, #152).</summary>
    public record ArticleSearchVisibilityDto(int ArticleId, int Days, DateOnly From, DateOnly To, IReadOnlyList<ArticleSearchEngineVisibilityDto> Engines);
}
