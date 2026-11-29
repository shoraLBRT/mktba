using Microsoft.EntityFrameworkCore;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services;

/// <summary>
/// Keeps <see cref="Article.OutgoingLinks"/> — the internal links of an article's text (O-11, #155) —
/// in step with the text. Every write of the text calls it before its own save, so the links are
/// written in the same transaction: a content save and a creation (<see cref="ArticleContentService"/>,
/// so also a rollback and an import) — the only paths that write the text (#188).
/// </summary>
public static class ArticleLinkIndex
{
    /// <summary>
    /// Sets the article's links to those of <paramref name="markdownTexts"/> (its opinions) and marks
    /// it indexed. <see cref="Article.OutgoingLinks"/> must be loaded (or the article new).
    /// </summary>
    public static void Apply(Article article, IEnumerable<string?> markdownTexts)
    {
        var slugs = ArticleLinkExtractor.Slugs(markdownTexts);
        var wanted = slugs.ToHashSet(StringComparer.Ordinal);
        foreach (var stale in article.OutgoingLinks.Where(link => !wanted.Contains(link.TargetSlug)).ToList())
        {
            article.OutgoingLinks.Remove(stale);
        }

        var kept = article.OutgoingLinks.Select(link => link.TargetSlug).ToHashSet(StringComparer.Ordinal);
        foreach (var slug in slugs.Where(slug => !kept.Contains(slug)))
        {
            article.OutgoingLinks.Add(new ArticleLink { ArticleId = article.Id, TargetSlug = slug });
        }

        article.LinksIndexed = true;
    }

    /// <summary>Rebuilds the links of a saved article from its opinions as stored; the caller saves.</summary>
    public static async Task RefreshAsync(ParagraphRepository paragraphs, int articleId, CancellationToken cancellationToken = default)
    {
        if (await paragraphs.GetArticleWithLinksAsync(articleId, cancellationToken) is { } article)
        {
            Apply(article, await paragraphs.GetOpinionContentsAsync(articleId, cancellationToken));
        }
    }
}

/// <summary>
/// Gives the articles saved before O-11 (#155) their link index. Runs before the API serves, after
/// the migrations; with nothing to do it costs one query. Kept in code, not in the migration, because
/// the rule is <see cref="ArticleLinkExtractor"/>, which SQL would have to repeat exactly.
/// </summary>
public static class ArticleLinkBackfill
{
    private const int BatchSize = 100;

    /// <summary>Indexes the articles not indexed yet; returns how many.</summary>
    public static async Task<int> RunAsync(MktbaDbContext db, CancellationToken cancellationToken = default)
    {
        var paragraphs = new ParagraphRepository(db);
        var indexed = 0;
        while (true)
        {
            // Trashed articles too: a restored one keeps its links.
            var batch = await db.Articles.IgnoreQueryFilters()
                .Where(article => !article.LinksIndexed)
                .OrderBy(article => article.Id)
                .Select(article => article.Id)
                .Take(BatchSize)
                .ToListAsync(cancellationToken);
            if (batch.Count == 0)
            {
                return indexed;
            }

            foreach (var articleId in batch)
            {
                await ArticleLinkIndex.RefreshAsync(paragraphs, articleId, cancellationToken);
            }

            await db.SaveChangesAsync(cancellationToken);
            db.ChangeTracker.Clear();
            indexed += batch.Count;
        }
    }
}
