using Mktba.Domain.Entities;

namespace Mktba.Application.Services.SearchVisibility;

/// <summary>
/// A search engine that is not there (N-10, #152): with <c>SearchVisibility:UseFake</c> (development,
/// e2e) it stands for both engines and generates the same numbers for the same day, marked as demo
/// data; tests pass their own <c>days</c> to script what an engine answers.
/// </summary>
public sealed class FakeSearchVisibilityProvider : ISearchVisibilityProvider
{
    private static readonly string[] Queries =
    [
        "намаз в пути", "закят с зарплаты", "мазхабы ислама", "пост в рамадан", "условия омовения",
        "ханафитский мазхаб", "что нарушает пост", "сколько ракаатов в намазе", "дуа после намаза", "хадж и умра",
    ];

    private static readonly string[] Pages = ["/", "/search", "/en"];

    private readonly Func<DateOnly, SearchVisibilityDayData> _days;

    public FakeSearchVisibilityProvider(SearchEngine engine, Func<DateOnly, SearchVisibilityDayData>? days = null, bool isDemo = true)
    {
        Engine = engine;
        IsDemo = isDemo;
        _days = days ?? Generate;
    }

    public SearchEngine Engine { get; }

    public bool IsConfigured => true;

    public bool IsDemo { get; }

    /// <summary>The days fetched, in order.</summary>
    public List<DateOnly> Fetched { get; } = [];

    public Task<SearchVisibilityDayData> FetchDayAsync(DateOnly day, int maxRows, CancellationToken cancellationToken)
    {
        Fetched.Add(day);
        var data = _days(day);
        return Task.FromResult(data with { Queries = data.Queries.Take(maxRows).ToList(), Pages = data.Pages.Take(maxRows).ToList() });
    }

    /// <summary>Plausible numbers that depend only on the engine and the day.</summary>
    private SearchVisibilityDayData Generate(DateOnly day)
    {
        var random = new Random(day.DayNumber * 31 + (int)Engine);
        var queries = Queries
            .Select((query, index) => Stat(query, random, 400 / (index + 1)))
            .ToList();
        var pages = Pages
            .Select((page, index) => Stat(page, random, 900 / (index + 1)))
            .ToList();
        var impressions = queries.Sum(q => q.Impressions) + random.Next(50, 200);
        var clicks = queries.Sum(q => q.Clicks) + random.Next(5, 20);
        return new SearchVisibilityDayData(new SearchVisibilityStat(string.Empty, impressions, clicks, Math.Round(8 + random.NextDouble() * 6, 1)), queries, pages);
    }

    private static SearchVisibilityStat Stat(string text, Random random, int scale)
    {
        var impressions = random.Next(scale / 2 + 1, scale + 2);
        return new SearchVisibilityStat(text, impressions, random.Next(0, impressions / 8 + 2), Math.Round(1 + random.NextDouble() * 15, 1));
    }
}
