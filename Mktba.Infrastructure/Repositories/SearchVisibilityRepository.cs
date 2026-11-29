using Microsoft.EntityFrameworkCore;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Infrastructure.Repositories;

/// <summary>A query or a page summed over a period: weighted average position (by the impressions of the rows that have one).</summary>
public sealed record SearchVisibilityTotal(string Text, int? ArticleId, long Impressions, long Clicks, double? Position);

/// <summary>Stores the imported search engine statistics (N-10, #152) and reads them back for the dashboards.</summary>
public class SearchVisibilityRepository
{
    private readonly MktbaDbContext _context;

    public SearchVisibilityRepository(MktbaDbContext context)
    {
        _context = context;
    }

    /// <summary>The days of <paramref name="engine"/> in [<paramref name="from"/>, <paramref name="to"/>] already imported.</summary>
    public async Task<HashSet<DateOnly>> GetImportedDaysAsync(SearchEngine engine, DateOnly from, DateOnly to, CancellationToken cancellationToken = default)
    {
        var days = await _context.SearchVisibilityDays.AsNoTracking()
            .Where(d => d.Engine == engine && d.Day >= from && d.Day <= to)
            .Select(d => d.Day)
            .ToListAsync(cancellationToken);
        return [.. days];
    }

    /// <summary>
    /// Every public path an article is or was at (its slug and its old slugs, in its language) with
    /// the article's id: <c>/{slug}</c> for the default language, <c>/{locale}/{slug}</c> otherwise.
    /// Trashed articles are left out.
    /// </summary>
    public async Task<Dictionary<string, int>> GetArticlePathsAsync(CancellationToken cancellationToken = default)
    {
        var articles = await _context.Articles.AsNoTracking()
            .Select(a => new { a.Id, a.Locale, a.Slug })
            .ToListAsync(cancellationToken);
        var live = articles.Select(a => a.Id).ToHashSet();
        var redirects = await _context.ArticleSlugRedirects.AsNoTracking()
            .Select(r => new { r.ArticleId, r.Locale, r.Slug })
            .ToListAsync(cancellationToken);

        var paths = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var redirect in redirects.Where(r => live.Contains(r.ArticleId)))
        {
            paths[PathOf(redirect.Locale, redirect.Slug)] = redirect.ArticleId;
        }

        // A current slug wins over another article's old one.
        foreach (var article in articles)
        {
            paths[PathOf(article.Locale, article.Slug)] = article.Id;
        }

        return paths;
    }

    /// <summary>Replaces the day of <paramref name="day"/>'s engine with it and <paramref name="rows"/>, in one transaction.</summary>
    public async Task ReplaceDayAsync(SearchVisibilityDay day, IReadOnlyCollection<SearchVisibilityRow> rows, CancellationToken cancellationToken = default)
    {
        var relational = _context.Database.IsRelational();
        await using var transaction = relational ? await _context.Database.BeginTransactionAsync(cancellationToken) : null;

        await DeleteAsync(_context.SearchVisibilityDays.Where(d => d.Engine == day.Engine && d.Day == day.Day), cancellationToken);
        await DeleteAsync(_context.SearchVisibilityRows.Where(r => r.Engine == day.Engine && r.Day == day.Day), cancellationToken);

        _context.SearchVisibilityDays.Add(day);
        _context.SearchVisibilityRows.AddRange(rows);
        await _context.SaveChangesAsync(cancellationToken);
        _context.ChangeTracker.Clear();

        if (transaction is not null)
        {
            await transaction.CommitAsync(cancellationToken);
        }
    }

    /// <summary>Removes every day and row before <paramref name="day"/>; returns how many days went.</summary>
    public async Task<int> DeleteBeforeAsync(DateOnly day, CancellationToken cancellationToken = default)
    {
        await DeleteAsync(_context.SearchVisibilityRows.Where(r => r.Day < day), cancellationToken);
        return await DeleteAsync(_context.SearchVisibilityDays.Where(d => d.Day < day), cancellationToken);
    }

    /// <summary>The imported days of every engine in [<paramref name="from"/>, <paramref name="to"/>].</summary>
    public Task<List<SearchVisibilityDay>> GetDaysAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default)
        => _context.SearchVisibilityDays.AsNoTracking()
            .Where(d => d.Day >= from && d.Day <= to)
            .OrderBy(d => d.Day)
            .ToListAsync(cancellationToken);

    /// <summary>The latest imported day of each engine, with when it was imported.</summary>
    public async Task<Dictionary<SearchEngine, SearchVisibilityDay>> GetLatestDaysAsync(CancellationToken cancellationToken = default)
    {
        var latest = await _context.SearchVisibilityDays.AsNoTracking()
            .GroupBy(d => d.Engine)
            .Select(g => new { Engine = g.Key, Day = g.Max(d => d.Day), ImportedAtUtc = g.Max(d => d.ImportedAtUtc) })
            .ToListAsync(cancellationToken);
        return latest.ToDictionary(l => l.Engine, l => new SearchVisibilityDay { Engine = l.Engine, Day = l.Day, ImportedAtUtc = l.ImportedAtUtc });
    }

    /// <summary>
    /// The queries or pages of <paramref name="engine"/> summed over [<paramref name="from"/>,
    /// <paramref name="to"/>]: most impressions first, then most clicks, then the text.
    /// </summary>
    public async Task<List<SearchVisibilityTotal>> GetTopAsync(
        SearchEngine engine, SearchVisibilityRowKind kind, DateOnly from, DateOnly to, int limit, CancellationToken cancellationToken = default)
    {
        var totals = await _context.SearchVisibilityRows.AsNoTracking()
            .Where(r => r.Engine == engine && r.Kind == kind && r.Day >= from && r.Day <= to)
            .GroupBy(r => r.Text)
            .Select(g => new
            {
                Text = g.Key,
                ArticleId = g.Max(r => r.ArticleId),
                Impressions = g.Sum(r => (long)r.Impressions),
                Clicks = g.Sum(r => (long)r.Clicks),
                PositionSum = g.Sum(r => r.Position * r.Impressions),
                PositionWeight = g.Sum(r => r.Position != null ? (long)r.Impressions : 0L),
            })
            .OrderByDescending(t => t.Impressions)
            .ThenByDescending(t => t.Clicks)
            .ThenBy(t => t.Text)
            .Take(limit)
            .ToListAsync(cancellationToken);
        return totals
            .Select(t => new SearchVisibilityTotal(t.Text, t.ArticleId, t.Impressions, t.Clicks, Average(t.PositionSum, t.PositionWeight)))
            .ToList();
    }

    /// <summary>The pages of <paramref name="articleId"/> summed per engine over [<paramref name="from"/>, <paramref name="to"/>].</summary>
    public async Task<Dictionary<SearchEngine, SearchVisibilityTotal>> GetArticleTotalsAsync(
        int articleId, DateOnly from, DateOnly to, CancellationToken cancellationToken = default)
    {
        var totals = await _context.SearchVisibilityRows.AsNoTracking()
            .Where(r => r.ArticleId == articleId && r.Kind == SearchVisibilityRowKind.Page && r.Day >= from && r.Day <= to)
            .GroupBy(r => r.Engine)
            .Select(g => new
            {
                Engine = g.Key,
                Impressions = g.Sum(r => (long)r.Impressions),
                Clicks = g.Sum(r => (long)r.Clicks),
                PositionSum = g.Sum(r => r.Position * r.Impressions),
                PositionWeight = g.Sum(r => r.Position != null ? (long)r.Impressions : 0L),
            })
            .ToListAsync(cancellationToken);
        return totals.ToDictionary(
            t => t.Engine,
            t => new SearchVisibilityTotal(string.Empty, articleId, t.Impressions, t.Clicks, Average(t.PositionSum, t.PositionWeight)));
    }

    /// <summary>The path an article is served at in its language; the frontend's <c>localizedPath(locale, articleHref(slug))</c>, decoded.</summary>
    public static string PathOf(string locale, string slug)
    {
        var language = Locales.Normalize(locale) ?? Locales.Default;
        return language == Locales.Default ? "/" + slug : "/" + language + "/" + slug;
    }

    private static double? Average(double? sum, long weight) => weight > 0 && sum is { } total ? total / weight : null;

    // A set-based delete on PostgreSQL; the InMemory provider of the tests has none.
    private async Task<int> DeleteAsync<T>(IQueryable<T> rows, CancellationToken cancellationToken)
        where T : class
    {
        if (_context.Database.IsRelational())
        {
            return await rows.ExecuteDeleteAsync(cancellationToken);
        }

        var loaded = await rows.ToListAsync(cancellationToken);
        _context.RemoveRange(loaded);
        await _context.SaveChangesAsync(cancellationToken);
        return loaded.Count;
    }
}
