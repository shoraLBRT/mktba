namespace Mktba.Domain.Entities;

// Search visibility (N-10, #152): how the site shows in Yandex and Google search — impressions,
// clicks and average position by day, imported from Yandex Webmaster and Google Search Console.
// One import per engine and day (the day as the engine reports it); a re-import of a day replaces
// its rows. The queries come from the engines already aggregated over all their users: nothing here
// names a reader. Article ids are plain columns, like the analytics summaries (N-04, #98).

/// <summary>A search engine whose statistics the site imports.</summary>
public enum SearchEngine
{
    Yandex = 1,
    Google = 2,
}

/// <summary>What a <see cref="SearchVisibilityRow"/> counts.</summary>
public enum SearchVisibilityRowKind
{
    /// <summary>A search phrase.</summary>
    Query = 1,

    /// <summary>A page of the site, by its path.</summary>
    Page = 2,
}

/// <summary>One engine's totals on one day; the row also records that the day was imported.</summary>
public class SearchVisibilityDay
{
    public SearchEngine Engine { get; set; }

    public DateOnly Day { get; set; }

    /// <summary>Times a page of the site was shown in the results.</summary>
    public long Impressions { get; set; }

    /// <summary>Clicks from the results to the site.</summary>
    public long Clicks { get; set; }

    /// <summary>The average position of the site's pages in the results (1 = top); null when the engine gave none.</summary>
    public double? Position { get; set; }

    /// <summary>When the day was last imported (UTC).</summary>
    public DateTime ImportedAtUtc { get; set; }
}

/// <summary>One query or one page of one engine on one day.</summary>
public class SearchVisibilityRow
{
    /// <summary>Longest stored query or path; longer ones are cut.</summary>
    public const int TextMaxLength = 512;

    public long Id { get; set; }

    public SearchEngine Engine { get; set; }

    public DateOnly Day { get; set; }

    public SearchVisibilityRowKind Kind { get; set; }

    /// <summary>The query, or the page's path (decoded, without host and query string).</summary>
    public string Text { get; set; } = string.Empty;

    /// <summary>The article at the page's path when it was imported; null for a query or another page.</summary>
    public int? ArticleId { get; set; }

    public int Impressions { get; set; }

    public int Clicks { get; set; }

    /// <summary>The average position in the results; null when the engine gave none.</summary>
    public double? Position { get; set; }
}
