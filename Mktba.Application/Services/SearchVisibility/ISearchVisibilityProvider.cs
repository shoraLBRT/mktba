using Mktba.Domain.Entities;

namespace Mktba.Application.Services.SearchVisibility;

/// <summary>
/// One search engine's statistics of the site (N-10, #152): Yandex Webmaster, Google Search Console,
/// or <see cref="FakeSearchVisibilityProvider"/> in development, e2e and tests.
/// </summary>
public interface ISearchVisibilityProvider
{
    SearchEngine Engine { get; }

    /// <summary>The credentials are set: the engine is imported and shown as connected.</summary>
    bool IsConfigured { get; }

    /// <summary>The numbers are generated, not the engine's: the dashboard says so.</summary>
    bool IsDemo { get; }

    /// <summary>
    /// The engine's numbers for <paramref name="day"/>: its totals, the top
    /// <paramref name="maxRows"/> queries and pages. Throws <see cref="SearchVisibilityProviderException"/>
    /// when the engine refuses or cannot be reached.
    /// </summary>
    Task<SearchVisibilityDayData> FetchDayAsync(DateOnly day, int maxRows, CancellationToken cancellationToken);
}

/// <summary>Impressions, clicks and average position of a query, a page or the whole site.</summary>
/// <param name="Text">The query, or the page's URL or path; empty for totals.</param>
public sealed record SearchVisibilityStat(string Text, long Impressions, long Clicks, double? Position);

/// <summary>One engine's day: totals, queries and pages (pages as the engine names them, absolute URLs or paths).</summary>
public sealed record SearchVisibilityDayData(
    SearchVisibilityStat Totals,
    IReadOnlyList<SearchVisibilityStat> Queries,
    IReadOnlyList<SearchVisibilityStat> Pages);

/// <summary>An engine's API refused a request or could not be reached. The message holds no credential.</summary>
public sealed class SearchVisibilityProviderException(string message, Exception? inner = null) : Exception(message, inner);
