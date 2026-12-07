using Microsoft.EntityFrameworkCore;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Infrastructure.Repositories
{
    public class ArticleRepository : GenericRepository<Article>
    {
        public ArticleRepository(MktbaDbContext context) : base(context) { }

        public Task<List<Article>> GetAllWithHierarchyAsync(CancellationToken cancellationToken = default)
            => _dbSet
                .Include(article => article.ChildArticles)
                .Include(article => article.Paragraphs)
                .Include(article => article.InfoboxFields)
                .Include(article => article.RelatedLinks)
                .ToListAsync(cancellationToken);

        /// <summary>The articles <paramref name="viewer"/> may read, with their content rows and co-authors.</summary>
        public Task<List<Article>> GetAllWithParagraphsAsync(ArticleViewer viewer, CancellationToken cancellationToken = default)
            => _dbSet
                .VisibleTo(viewer)
                .Include(article => article.CoAuthors)
                .Include(article => article.Paragraphs)
                .Include(article => article.InfoboxFields)
                .Include(article => article.RelatedLinks)
                .ToListAsync(cancellationToken);

        /// <summary>
        /// Projects every article to <see cref="ArticleNavigationRow"/> in a single query, ordered by
        /// parent, then by <see cref="Article.Order"/> among siblings, then by id.
        /// Content presence is computed in SQL (EXISTS over paragraphs and infobox fields), so no
        /// child rows are loaded. Only the articles <paramref name="viewer"/> may read are returned,
        /// each marked with whether the viewer may edit it (<see cref="ArticleViewer.CanEdit(Article)"/>).
        /// </summary>
        public Task<List<ArticleNavigationRow>> GetNavigationRowsAsync(ArticleViewer viewer, CancellationToken cancellationToken = default)
        {
            var editsAny = viewer.EditsAnyArticle;
            var userId = viewer.UserId;
            return _dbSet
                .AsNoTracking()
                .VisibleTo(viewer)
                .OrderBy(article => article.ParentArticleId)
                .ThenBy(article => article.Order)
                .ThenBy(article => article.Id)
                .Select(article => new ArticleNavigationRow(
                    article.Id,
                    article.Title,
                    article.Slug,
                    article.ParentArticleId,
                    article.Status,
                    article.Paragraphs.Any()
                        || article.InfoboxFields.Any()
                        || !string.IsNullOrWhiteSpace(article.InfoboxTitle)
                        || !string.IsNullOrWhiteSpace(article.InfoboxSubtitle),
                    editsAny
                        || (userId != null && article.AuthorId == userId)
                        || (userId != null && article.CoAuthors.Any(coAuthor => coAuthor.UserId == userId)),
                    article.Locale))
                .ToListAsync(cancellationToken);
        }

        /// <summary>
        /// Counts the articles <paramref name="viewer"/> may see by status, and those with content,
        /// in two aggregate queries: no article or content row is loaded (A-07, #95). Content follows
        /// the rule of <c>hasContent</c> on the article DTO: an opinion in a paragraph, an infobox
        /// field, a non-blank infobox title or subtitle, or a non-blank summary.
        /// </summary>
        public async Task<ArticleSummaryCounts> GetSummaryCountsAsync(ArticleViewer viewer, CancellationToken cancellationToken = default)
        {
            var visible = _dbSet.AsNoTracking().VisibleTo(viewer);
            var byStatus = await visible
                .GroupBy(article => article.Status)
                .Select(group => new { Status = group.Key, Count = group.Count() })
                .ToDictionaryAsync(row => row.Status, row => row.Count, cancellationToken);
            var withContent = await visible
                .CountAsync(article =>
                    article.Paragraphs.Any(paragraph => paragraph.Opinions.Any())
                    || article.InfoboxFields.Any()
                    || (article.InfoboxTitle != null && article.InfoboxTitle.Trim() != "")
                    || (article.InfoboxSubtitle != null && article.InfoboxSubtitle.Trim() != "")
                    || (article.Summary != null && article.Summary.Trim() != ""),
                    cancellationToken);
            return new ArticleSummaryCounts(byStatus, withContent);
        }

        /// <summary>
        /// Every article an anonymous reader may see (Published), projected to
        /// <see cref="ArticleSitemapRow"/> in a single query with no content rows.
        /// </summary>
        public Task<List<ArticleSitemapRow>> GetSitemapRowsAsync(CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .VisibleTo(ArticleViewer.Anonymous)
                .OrderBy(article => article.Id)
                .Select(article => new ArticleSitemapRow(
                    article.Id,
                    article.ParentArticleId,
                    article.Slug,
                    article.Locale,
                    article.TranslationGroupId,
                    article.NoIndex
                        || !(article.Paragraphs.Any(paragraph => paragraph.Opinions.Any())
                            || article.InfoboxFields.Any()
                            || (article.InfoboxTitle != null && article.InfoboxTitle.Trim() != "")
                            || (article.InfoboxSubtitle != null && article.InfoboxSubtitle.Trim() != "")
                            || (article.Summary != null && article.Summary.Trim() != "")),
                    article.UpdatedAt))
                .ToListAsync(cancellationToken);

        /// <summary>
        /// Every article an anonymous reader may see (Published), projected to
        /// <see cref="ArticleRecentRow"/> in a single query with no content rows.
        /// </summary>
        public Task<List<ArticleRecentRow>> GetRecentRowsAsync(CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .VisibleTo(ArticleViewer.Anonymous)
                .Select(article => new ArticleRecentRow(
                    article.Id,
                    article.ParentArticleId,
                    article.Title,
                    article.Slug,
                    article.Summary,
                    article.Locale,
                    article.Paragraphs.Any(paragraph => paragraph.Opinions.Any())
                        || article.InfoboxFields.Any()
                        || (article.InfoboxTitle != null && article.InfoboxTitle.Trim() != "")
                        || (article.InfoboxSubtitle != null && article.InfoboxSubtitle.Trim() != "")
                        || (article.Summary != null && article.Summary.Trim() != ""),
                    article.PublishedAt,
                    article.UpdatedAt))
                .ToListAsync(cancellationToken);

        /// <summary>
        /// The articles <paramref name="articleIds"/>, untracked, with their paragraphs and opinions
        /// (the description's excerpt), the author and the co-authors' users (O-14, #156: the feed).
        /// </summary>
        public Task<List<Article>> GetFeedArticlesAsync(IReadOnlyCollection<int> articleIds, CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .Where(article => articleIds.Contains(article.Id))
                .Include(article => article.Paragraphs)
                    .ThenInclude(p => p.Opinions)
                .Include(article => article.Author)
                .Include(article => article.CoAuthors)
                    .ThenInclude(coAuthor => coAuthor.User)
                .AsSplitQuery()
                .ToListAsync(cancellationToken);

        /// <summary>The ids of the articles that count as verified (<see cref="VerifiedArticles"/>, V-08, #124).</summary>
        public Task<HashSet<int>> GetVerifiedIdsAsync(CancellationToken cancellationToken = default)
            => VerifiedArticles.LoadIdsAsync(_context, cancellationToken);

        /// <summary>
        /// Ids of the Published articles user <paramref name="userId"/> wrote or co-authored.
        /// </summary>
        public async Task<HashSet<int>> GetPublishedIdsCreditedToAsync(int userId, CancellationToken cancellationToken = default)
            => (await _dbSet
                .AsNoTracking()
                .VisibleTo(ArticleViewer.Anonymous)
                .Where(article => article.AuthorId == userId || article.CoAuthors.Any(coAuthor => coAuthor.UserId == userId))
                .Select(article => article.Id)
                .ToListAsync(cancellationToken)).ToHashSet();

        /// <summary>
        /// One page of the articles <paramref name="viewer"/> may read, filtered and sorted by
        /// <paramref name="query"/>, and the number of matching articles. Two queries — the count and
        /// the page — and no paragraph, infobox or link rows are read.
        /// </summary>
        public async Task<(List<ArticleListRow> Rows, int Total)> GetListPageAsync(
            ArticleListQuery query, ArticleViewer viewer, CancellationToken cancellationToken = default)
        {
            var articles = _dbSet.AsNoTracking().VisibleTo(viewer);

            if (!string.IsNullOrWhiteSpace(query.Search))
            {
                var term = query.Search.Trim().ToLower();
                articles = articles.Where(article => article.Title.ToLower().Contains(term) || article.Slug.ToLower().Contains(term));
            }

            if (query.Status is ArticleStatus status)
            {
                articles = articles.Where(article => article.Status == status);
            }

            if (query.AuthorId is int authorId)
            {
                articles = articles.Where(article => article.AuthorId == authorId);
            }

            if (query.Mine)
            {
                var userId = viewer.UserId;
                articles = articles.Where(article =>
                    userId != null
                    && (article.AuthorId == userId || article.CoAuthors.Any(coAuthor => coAuthor.UserId == userId)));
            }

            if (!string.IsNullOrWhiteSpace(query.Tag))
            {
                var tagKey = query.Tag;
                articles = articles.Where(article => article.TagLinks.Any(link => link.Tag.NormalizedName == tagKey));
            }

            if (!string.IsNullOrWhiteSpace(query.Locale))
            {
                var locale = query.Locale.Trim().ToLower();
                articles = articles.Where(article => article.Locale == locale);
            }

            var total = await articles.CountAsync(cancellationToken);
            var rows = await Sorted(articles, query.Sort, query.Direction)
                .Skip((query.Page - 1) * query.PageSize)
                .Take(query.PageSize)
                .Select(article => new ArticleListRow(
                    article.Id,
                    article.Title,
                    article.Slug,
                    article.Locale,
                    article.Status,
                    article.ParentArticleId,
                    article.AuthorId,
                    article.CoAuthors.Select(coAuthor => coAuthor.UserId).ToList(),
                    article.TagLinks.OrderBy(link => link.Order).Select(link => link.Tag.Name).ToList(),
                    article.Paragraphs.Count,
                    article.CreatedAt,
                    article.UpdatedAt,
                    article.PublishedAt))
                .ToListAsync(cancellationToken);
            return (rows, total);
        }

        private static IOrderedQueryable<Article> Sorted(IQueryable<Article> articles, ArticleListSort sort, SortDirection direction)
        {
            var descending = direction == SortDirection.Desc;
            IOrderedQueryable<Article> sorted = sort switch
            {
                ArticleListSort.CreatedAt => descending
                    ? articles.OrderByDescending(article => article.CreatedAt)
                    : articles.OrderBy(article => article.CreatedAt),
                ArticleListSort.PublishedAt => descending
                    ? articles.OrderBy(article => article.PublishedAt == null).ThenByDescending(article => article.PublishedAt)
                    : articles.OrderBy(article => article.PublishedAt == null).ThenBy(article => article.PublishedAt),
                ArticleListSort.Title => descending
                    ? articles.OrderByDescending(article => article.Title)
                    : articles.OrderBy(article => article.Title),
                // Status is stored as text; sort by the workflow instead of the alphabet.
                ArticleListSort.Status => descending
                    ? articles.OrderByDescending(article => article.Status == ArticleStatus.Draft ? 0
                        : article.Status == ArticleStatus.InReview ? 1
                        : article.Status == ArticleStatus.Published ? 2 : 3)
                    : articles.OrderBy(article => article.Status == ArticleStatus.Draft ? 0
                        : article.Status == ArticleStatus.InReview ? 1
                        : article.Status == ArticleStatus.Published ? 2 : 3),
                _ => descending
                    ? articles.OrderByDescending(article => article.UpdatedAt)
                    : articles.OrderBy(article => article.UpdatedAt),
            };
            return descending ? sorted.ThenByDescending(article => article.Id) : sorted.ThenBy(article => article.Id);
        }

        /// <summary>The article's status and owners for a permission check; null if there is no such article.</summary>
        public async Task<ArticleAccessRow?> GetAccessRowAsync(int articleId, CancellationToken cancellationToken = default)
        {
            var row = await _dbSet
                .AsNoTracking()
                .Where(article => article.Id == articleId)
                .Select(article => new
                {
                    article.Id,
                    article.Status,
                    article.AuthorId,
                    CoAuthorIds = article.CoAuthors.Select(coAuthor => coAuthor.UserId).ToList(),
                })
                .FirstOrDefaultAsync(cancellationToken);
            return row is null ? null : new ArticleAccessRow(row.Id, row.Status, row.AuthorId, row.CoAuthorIds);
        }

        public Task<Article?> GetByIdWithContentAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet
                .Include(article => article.Paragraphs)
                    .ThenInclude(p => p.Opinions)
                        .ThenInclude(o => o.OpinionSchools)
                .Include(article => article.Paragraphs)
                    .ThenInclude(p => p.Opinions)
                        .ThenInclude(o => o.Sources)
                            .ThenInclude(c => c.Source)
                .Include(article => article.TagLinks)
                    .ThenInclude(link => link.Tag)
                .Include(article => article.InfoboxFields)
                .Include(article => article.RelatedLinks)
                    .ThenInclude(link => link.RelatedArticle)
                .Include(article => article.CoAuthors)
                .Include(article => article.OutgoingLinks)
                .AsSplitQuery()
                .FirstOrDefaultAsync(article => article.Id == articleId, cancellationToken);

        /// <summary>
        /// The article with its content read fresh from the database, untracked — what a revision
        /// snapshot is built from right after a save.
        /// </summary>
        public Task<Article?> GetByIdWithContentUntrackedAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .Include(article => article.Paragraphs)
                    .ThenInclude(p => p.Opinions)
                        .ThenInclude(o => o.OpinionSchools)
                .Include(article => article.Paragraphs)
                    .ThenInclude(p => p.Opinions)
                        .ThenInclude(o => o.Sources)
                            .ThenInclude(c => c.Source)
                .Include(article => article.TagLinks)
                    .ThenInclude(link => link.Tag)
                .Include(article => article.InfoboxFields)
                .Include(article => article.RelatedLinks)
                    .ThenInclude(link => link.RelatedArticle)
                .AsSplitQuery()
                .FirstOrDefaultAsync(article => article.Id == articleId, cancellationToken);

        /// <summary>
        /// The users credited on the article who have a display name: the author first, then the
        /// co-authors by user id. A user without a display name is left out.
        /// </summary>
        public async Task<List<ArticleCreditRow>> ListNamedCreditsAsync(int articleId, CancellationToken cancellationToken = default)
        {
            var rows = await _context.Users
                .AsNoTracking()
                .Where(user => user.DisplayName != null && user.Slug != null)
                .Select(user => new
                {
                    user.Id,
                    user.DisplayName,
                    user.Slug,
                    IsAuthor = _dbSet.Any(article => article.Id == articleId && article.AuthorId == user.Id),
                    IsCoAuthor = _dbSet.Any(article =>
                        article.Id == articleId && article.CoAuthors.Any(coAuthor => coAuthor.UserId == user.Id)),
                    HasPublicPage = _dbSet.Any(article =>
                        article.Status == ArticleStatus.Published
                        && (article.AuthorId == user.Id || article.CoAuthors.Any(coAuthor => coAuthor.UserId == user.Id)))
                })
                .Where(row => row.IsAuthor || row.IsCoAuthor)
                .OrderByDescending(row => row.IsAuthor)
                .ThenBy(row => row.Id)
                .ToListAsync(cancellationToken);

            return rows.Select(row => new ArticleCreditRow(row.DisplayName!, row.Slug!, row.HasPublicPage)).ToList();
        }

        /// <summary>The id of the article in <paramref name="locale"/> whose current slug is <paramref name="slug"/>, if any.</summary>
        public Task<int?> FindIdBySlugAsync(string locale, string slug, CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .Where(article => article.Locale == locale && article.Slug == slug)
                .Select(article => (int?)article.Id)
                .FirstOrDefaultAsync(cancellationToken);

        /// <summary>
        /// «Упоминается в» (O-11, #155): the Published articles of <paramref name="locale"/>, other than
        /// <paramref name="articleId"/>, whose text links to its current slug or one of its old slugs
        /// there, by title.
        /// </summary>
        public async Task<List<ArticleLinkCardRow>> ListMentioningAsync(
            int articleId, string slug, string locale, int limit, CancellationToken cancellationToken = default)
        {
            var slugs = await _context.ArticleSlugRedirects
                .AsNoTracking()
                .Where(redirect => redirect.ArticleId == articleId && redirect.Locale == locale)
                .Select(redirect => redirect.Slug)
                .ToListAsync(cancellationToken);
            slugs.Add(slug);
            return await _dbSet
                .AsNoTracking()
                .Where(article => article.Id != articleId
                    && article.Status == ArticleStatus.Published
                    && article.Locale == locale
                    && article.OutgoingLinks.Any(link => slugs.Contains(link.TargetSlug)))
                .OrderBy(article => article.Title)
                .ThenBy(article => article.Id)
                .Take(limit)
                .Select(article => new ArticleLinkCardRow(article.Id, article.Title, article.Slug))
                .ToListAsync(cancellationToken);
        }

        /// <summary>
        /// Related articles picked automatically (O-11, #155): Published articles of the article's locale
        /// with text, not the article nor its children — those sharing most of <paramref name="tagIds"/>
        /// first (then by title), then the children of <paramref name="parentId"/> in tree order.
        /// </summary>
        public async Task<List<ArticleLinkCardRow>> ListSuggestedAsync(
            int articleId, string locale, IReadOnlyCollection<int> tagIds, int? parentId, int limit, CancellationToken cancellationToken = default)
        {
            var candidates = _dbSet
                .AsNoTracking()
                .Where(article => article.Id != articleId
                    && article.Status == ArticleStatus.Published
                    && article.Locale == locale
                    && (article.ParentArticleId == null || article.ParentArticleId != articleId)
                    && article.Paragraphs.Any());
            var suggested = tagIds.Count == 0
                ? new List<ArticleLinkCardRow>()
                : await candidates
                    .Where(article => article.TagLinks.Any(link => tagIds.Contains(link.TagId)))
                    .OrderByDescending(article => article.TagLinks.Count(link => tagIds.Contains(link.TagId)))
                    .ThenBy(article => article.Title)
                    .ThenBy(article => article.Id)
                    .Take(limit)
                    .Select(article => new ArticleLinkCardRow(article.Id, article.Title, article.Slug))
                    .ToListAsync(cancellationToken);
            if (suggested.Count < limit && parentId is int parent)
            {
                var taken = suggested.Select(row => row.Id).ToList();
                suggested.AddRange(await candidates
                    .Where(article => article.ParentArticleId == parent && !taken.Contains(article.Id))
                    .OrderBy(article => article.Order)
                    .ThenBy(article => article.Id)
                    .Take(limit - suggested.Count)
                    .Select(article => new ArticleLinkCardRow(article.Id, article.Title, article.Slug))
                    .ToListAsync(cancellationToken));
            }

            return suggested;
        }

        /// <summary>The current slug of the article in <paramref name="locale"/> that used to have <paramref name="oldSlug"/>, if any.</summary>
        /// <remarks>Only articles <paramref name="viewer"/> may read are considered.</remarks>
        public Task<string?> FindRedirectTargetSlugAsync(string locale, string oldSlug, ArticleViewer viewer, CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .VisibleTo(viewer)
                .Where(article => article.SlugRedirects.Any(redirect => redirect.Locale == locale && redirect.Slug == oldSlug))
                .Select(article => article.Slug)
                .FirstOrDefaultAsync(cancellationToken);

        /// <summary>
        /// Whether <paramref name="slug"/> belongs to another article in <paramref name="locale"/>, as its
        /// current slug or as one of its redirects. Articles in other locales may use the same slug.
        /// The article <paramref name="exceptArticleId"/> may reuse its own old slugs. A trashed article
        /// keeps its slugs reserved, so it can be restored at the same address.
        /// </summary>
        public async Task<bool> IsSlugTakenAsync(string locale, string slug, int? exceptArticleId, CancellationToken cancellationToken = default)
            => await _dbSet.IgnoreQueryFilters().AnyAsync(
                   article => article.Locale == locale && article.Slug == slug && article.Id != exceptArticleId, cancellationToken)
               || await _context.ArticleSlugRedirects.AnyAsync(
                   redirect => redirect.Locale == locale && redirect.Slug == slug && redirect.ArticleId != exceptArticleId, cancellationToken);

        /// <summary>The redirects of one article, tracked so they can be changed.</summary>
        public Task<List<ArticleSlugRedirect>> GetSlugRedirectsAsync(int articleId, CancellationToken cancellationToken = default)
            => _context.ArticleSlugRedirects
                .Where(redirect => redirect.ArticleId == articleId)
                .ToListAsync(cancellationToken);

        public void AddSlugRedirect(ArticleSlugRedirect redirect) => _context.ArticleSlugRedirects.Add(redirect);

        public void RemoveSlugRedirect(ArticleSlugRedirect redirect) => _context.ArticleSlugRedirects.Remove(redirect);

        /// <summary>
        /// Whether <paramref name="slug"/> in <paramref name="locale"/> names a page that was removed on
        /// purpose (O-07): a slug, current or old, of an Archived or trashed article that had been
        /// published, or a tombstone of a purged article — unless an article has taken the slug since.
        /// </summary>
        public async Task<bool> IsSlugGoneAsync(string locale, string slug, CancellationToken cancellationToken = default)
        {
            var archived = await _dbSet.IgnoreQueryFilters().AnyAsync(
                article => article.Locale == locale
                    && (article.Status == ArticleStatus.Archived || article.DeletedAt != null)
                    && article.PublishedAt != null
                    && (article.Slug == slug || article.SlugRedirects.Any(redirect => redirect.Locale == locale && redirect.Slug == slug)),
                cancellationToken);
            if (archived)
            {
                return true;
            }

            return await _context.DeletedArticleSlugs.AnyAsync(deleted => deleted.Locale == locale && deleted.Slug == slug, cancellationToken)
                && !await IsSlugTakenAsync(locale, slug, exceptArticleId: null, cancellationToken);
        }

        /// <summary>
        /// Records the slugs of an article being deleted as tombstones dated <paramref name="deletedAt"/>;
        /// a slug that already has one gets the new date. Changes are saved by the caller.
        /// </summary>
        public async Task AddDeletedSlugsAsync(string locale, IReadOnlyCollection<string> slugs, DateTime deletedAt, CancellationToken cancellationToken = default)
        {
            var existing = await _context.DeletedArticleSlugs
                .Where(deleted => deleted.Locale == locale && slugs.Contains(deleted.Slug))
                .ToListAsync(cancellationToken);
            foreach (var slug in slugs)
            {
                var tombstone = existing.FirstOrDefault(deleted => deleted.Slug == slug);
                if (tombstone is null)
                {
                    _context.DeletedArticleSlugs.Add(new DeletedArticleSlug { Locale = locale, Slug = slug, DeletedAt = deletedAt });
                }
                else
                {
                    tombstone.DeletedAt = deletedAt;
                }
            }
        }

        /// <summary>The article with its co-author rows, tracked so they can be changed.</summary>
        public Task<Article?> GetByIdWithCoAuthorsAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet
                .Include(article => article.CoAuthors)
                .FirstOrDefaultAsync(article => article.Id == articleId, cancellationToken);

        /// <summary>Every article's parent id, keyed by article id — the whole hierarchy in one query.</summary>
        public Task<Dictionary<int, int?>> GetParentIdsAsync(CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .ToDictionaryAsync(article => article.Id, article => article.ParentArticleId, cancellationToken);

        /// <summary>Every article outside the trash as a tree node (id, parent, title, order), untracked, in one query.</summary>
        public Task<List<ArticleTreeRow>> GetTreeRowsAsync(CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .Select(article => new ArticleTreeRow(article.Id, article.ParentArticleId, article.Title, article.Order))
                .ToListAsync(cancellationToken);

        /// <summary>The articles with these ids outside the trash, tracked.</summary>
        public Task<List<Article>> GetByIdsAsync(IReadOnlyCollection<int> articleIds, CancellationToken cancellationToken = default)
            => _dbSet
                .Where(article => articleIds.Contains(article.Id))
                .ToListAsync(cancellationToken);

        /// <summary>The children of <paramref name="parentId"/> (roots for null), tracked, in tree order.</summary>
        public Task<List<Article>> GetSiblingsAsync(int? parentId, CancellationToken cancellationToken = default)
            => _dbSet
                .Where(article => article.ParentArticleId == parentId)
                .OrderBy(article => article.Order)
                .ThenBy(article => article.Id)
                .ToListAsync(cancellationToken);

        /// <summary>
        /// Every article of the translation group (trashed ones excluded), ordered by locale. The caller
        /// decides which of them a viewer may see.
        /// </summary>
        public async Task<List<ArticleTranslationRow>> ListTranslationGroupAsync(Guid groupId, CancellationToken cancellationToken = default)
        {
            var rows = await _dbSet
                .AsNoTracking()
                .Where(article => article.TranslationGroupId == groupId)
                .OrderBy(article => article.Locale)
                .Select(article => new
                {
                    article.Id,
                    article.Locale,
                    article.Slug,
                    article.Title,
                    article.Status,
                    article.AuthorId,
                    CoAuthorIds = article.CoAuthors.Select(coAuthor => coAuthor.UserId).ToList(),
                    LatestRevision = _context.ArticleRevisions
                        .Where(revision => revision.ArticleId == article.Id)
                        .Max(revision => (int?)revision.Number) ?? 0,
                    article.NoIndex,
                })
                .ToListAsync(cancellationToken);
            return rows
                .Select(row => new ArticleTranslationRow(
                    row.Id, row.Locale, row.Slug, row.Title, row.Status, row.AuthorId, row.CoAuthorIds, row.LatestRevision, row.NoIndex))
                .ToList();
        }

        /// <summary>The <see cref="Article.Order"/> that places a new child of <paramref name="parentId"/> last.</summary>
        public async Task<int> GetNextSiblingOrderAsync(int? parentId, CancellationToken cancellationToken = default)
            => (await _dbSet
                .Where(article => article.ParentArticleId == parentId)
                .MaxAsync(article => (int?)article.Order, cancellationToken) ?? -1) + 1;

        /// <summary>Every article, trashed ones included.</summary>
        public Task<int> CountAsync(CancellationToken cancellationToken = default)
            => _dbSet.IgnoreQueryFilters().CountAsync(cancellationToken);

        public Task NullifyAllParentIdsAsync(CancellationToken cancellationToken = default)
            => _dbSet.IgnoreQueryFilters().ExecuteUpdateAsync(
                s => s.SetProperty(a => a.ParentArticleId, (int?)null),
                cancellationToken);

        /// <summary>Deletes every article, trashed ones included.</summary>
        public Task DeleteAllAsync(CancellationToken cancellationToken = default)
            => _dbSet.IgnoreQueryFilters().ExecuteDeleteAsync(cancellationToken);

        /// <summary>Whether an article with this id exists outside the trash.</summary>
        public Task<bool> ExistsAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet.AnyAsync(article => article.Id == articleId, cancellationToken);

        /// <summary>The ids of the article's paragraphs in the working copy.</summary>
        public async Task<HashSet<int>> GetParagraphIdsAsync(int articleId, CancellationToken cancellationToken = default)
            => (await _context.Paragraphs.AsNoTracking()
                .Where(paragraph => paragraph.ArticleId == articleId)
                .Select(paragraph => paragraph.Id)
                .ToListAsync(cancellationToken))
                .ToHashSet();

        /// <summary>Whether the article has children that are not in the trash.</summary>
        public Task<bool> HasChildrenAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet.AnyAsync(article => article.ParentArticleId == articleId, cancellationToken);

        /// <summary>A trashed article, tracked; null when there is none with this id or it is not in the trash.</summary>
        public Task<Article?> GetTrashedAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(article => article.Id == articleId && article.DeletedAt != null, cancellationToken);

        /// <summary>Whether <paramref name="articleId"/> names an article in the trash.</summary>
        public Task<bool> IsTrashedAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet
                .IgnoreQueryFilters()
                .AnyAsync(article => article.Id == articleId && article.DeletedAt != null, cancellationToken);

        /// <summary>The trashed articles with these ids, tracked.</summary>
        public Task<List<Article>> GetTrashedByIdsAsync(IReadOnlyCollection<int> articleIds, CancellationToken cancellationToken = default)
            => _dbSet
                .IgnoreQueryFilters()
                .Where(article => articleIds.Contains(article.Id) && article.DeletedAt != null)
                .ToListAsync(cancellationToken);

        /// <summary>Forgets every tracked change, so a failed save is not retried by the next one.</summary>
        public void ClearTracking() => _context.ChangeTracker.Clear();

        /// <summary>The trashed children of an article, tracked.</summary>
        public Task<List<Article>> GetTrashedChildrenAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet
                .IgnoreQueryFilters()
                .Where(article => article.ParentArticleId == articleId && article.DeletedAt != null)
                .ToListAsync(cancellationToken);

        /// <summary>The trash, most recently trashed first.</summary>
        public Task<List<ArticleTrashRow>> GetTrashRowsAsync(CancellationToken cancellationToken = default)
            => _dbSet
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(article => article.DeletedAt != null)
                .OrderByDescending(article => article.DeletedAt)
                .ThenByDescending(article => article.Id)
                .Select(article => new ArticleTrashRow(
                    article.Id,
                    article.Title,
                    article.Slug,
                    article.Locale,
                    article.Status,
                    article.DeletedAt!.Value,
                    article.DeletedBy == null ? null : article.DeletedBy.DisplayName,
                    article.ParentArticleId,
                    article.ParentArticle == null ? null : article.ParentArticle.Title,
                    article.ParentArticle != null && article.ParentArticle.DeletedAt != null))
                .ToListAsync(cancellationToken);

        /// <summary>
        /// The canonical schools' slugs and ids, by id: the scopes a scholar's review can have, each
        /// with a fingerprint per revision (V-05, #121).
        /// </summary>
        public async Task<List<(string Slug, int Id)>> GetReviewScopeSchoolsAsync(CancellationToken cancellationToken = default)
            => (await _context.Schools
                .AsNoTracking()
                .Where(school => school.IsSystem)
                .OrderBy(school => school.Id)
                .Select(school => new { school.Slug, school.Id })
                .ToListAsync(cancellationToken))
                .Select(school => (school.Slug, school.Id))
                .ToList();

        /// <summary>Stages a new revision; revisions are never updated or removed through this repository.</summary>
        public Task AddRevisionAsync(ArticleRevision revision, CancellationToken cancellationToken = default)
            => _context.ArticleRevisions.AddAsync(revision, cancellationToken).AsTask();

        /// <summary>
        /// When <paramref name="userId"/> saved a revision (of any article, restores included) at or
        /// after <paramref name="fromUtc"/>: one time per revision, unordered.
        /// </summary>
        public Task<List<DateTime>> GetRevisionTimesByAuthorAsync(int userId, DateTime fromUtc, CancellationToken cancellationToken = default)
            => _context.ArticleRevisions
                .AsNoTracking()
                .Where(revision => revision.AuthorId == userId && revision.CreatedAt >= fromUtc)
                .Select(revision => revision.CreatedAt)
                .ToListAsync(cancellationToken);

        /// <summary>
        /// When the articles written or co-authored by <paramref name="userId"/> were first published,
        /// for those first published at or after <paramref name="fromUtc"/> (whatever their status now).
        /// </summary>
        public Task<List<DateTime>> GetFirstPublicationTimesCreditedToAsync(
            int userId, DateTime fromUtc, CancellationToken cancellationToken = default)
            => _dbSet
                .AsNoTracking()
                .Where(article => article.PublishedAt != null && article.PublishedAt >= fromUtc
                    && (article.AuthorId == userId || article.CoAuthors.Any(coAuthor => coAuthor.UserId == userId)))
                .Select(article => article.PublishedAt!.Value)
                .ToListAsync(cancellationToken);

        /// <summary>The highest revision number of the article, 0 if it has none yet.</summary>
        public async Task<int> GetLatestRevisionNumberAsync(int articleId, CancellationToken cancellationToken = default)
            => await _context.ArticleRevisions
                .Where(r => r.ArticleId == articleId)
                .MaxAsync(r => (int?)r.Number, cancellationToken) ?? 0;

        /// <summary>
        /// The number of the revision the working copy holds, 0 if the article has none: the published
        /// one for a Published article (a newer one is an edit waiting for review, A-04b #253), else the latest.
        /// </summary>
        public async Task<int> GetServedRevisionNumberAsync(int articleId, CancellationToken cancellationToken = default)
            => await _dbSet
                .Where(article => article.Id == articleId
                    && article.Status == ArticleStatus.Published
                    && article.PublishedRevision != null)
                .Select(article => (int?)article.PublishedRevision!.Number)
                .FirstOrDefaultAsync(cancellationToken)
                ?? await GetLatestRevisionNumberAsync(articleId, cancellationToken);

        /// <summary>The id of the article's latest revision, null if it has none.</summary>
        public Task<int?> GetLatestRevisionIdAsync(int articleId, CancellationToken cancellationToken = default)
            => _context.ArticleRevisions
                .Where(r => r.ArticleId == articleId)
                .OrderByDescending(r => r.Number)
                .Select(r => (int?)r.Id)
                .FirstOrDefaultAsync(cancellationToken);

        /// <summary>
        /// The edit of a Published article waiting for review (A-04b, #253), or null when there is none:
        /// the article is Published, has a published revision, and a newer revision was saved since.
        /// <see cref="ArticlePendingEditRow.ReturnedAt"/> is set when a reviewer returned the newest revision.
        /// </summary>
        public async Task<ArticlePendingEditRow?> GetPendingEditAsync(int articleId, CancellationToken cancellationToken = default)
        {
            var row = await _dbSet
                .AsNoTracking()
                .Where(article => article.Id == articleId
                    && article.Status == ArticleStatus.Published
                    && article.PublishedRevision != null)
                .Select(article => new
                {
                    PublishedId = article.PublishedRevision!.Id,
                    PublishedNumber = article.PublishedRevision.Number,
                })
                .FirstOrDefaultAsync(cancellationToken);
            if (row is null)
            {
                return null;
            }

            var latest = await _context.ArticleRevisions
                .AsNoTracking()
                .Where(revision => revision.ArticleId == articleId)
                .OrderByDescending(revision => revision.Number)
                .Select(revision => new { revision.Id, revision.Number, revision.AuthorId })
                .FirstOrDefaultAsync(cancellationToken);
            if (latest is null || latest.Number <= row.PublishedNumber)
            {
                return null;
            }

            var returned = await _context.ArticleStatusChanges
                .AsNoTracking()
                .Include(change => change.ChangedBy)
                .Where(change => change.ArticleId == articleId
                    && change.FromStatus == ArticleStatus.Published
                    && change.ToStatus == ArticleStatus.Published
                    && change.RevisionNumber == latest.Number)
                .OrderByDescending(change => change.ChangedAt)
                .ThenByDescending(change => change.Id)
                .FirstOrDefaultAsync(cancellationToken);
            return new ArticlePendingEditRow(
                latest.Id,
                latest.Number,
                latest.AuthorId,
                row.PublishedId,
                row.PublishedNumber,
                returned?.ChangedAt,
                returned?.ChangedBy?.DisplayName,
                returned?.Comment);
        }

        /// <summary>Stages a logged status move (A-04, #87); the log is never updated or pruned.</summary>
        public Task AddStatusChangeAsync(ArticleStatusChange change, CancellationToken cancellationToken = default)
            => _context.ArticleStatusChanges.AddAsync(change, cancellationToken).AsTask();

        /// <summary>The article's latest logged status move with the user who made it, or null.</summary>
        public Task<ArticleStatusChange?> GetLatestStatusChangeAsync(int articleId, CancellationToken cancellationToken = default)
            => _context.ArticleStatusChanges
                .AsNoTracking()
                .Include(c => c.ChangedBy)
                .Where(c => c.ArticleId == articleId)
                .OrderByDescending(c => c.ChangedAt)
                .ThenByDescending(c => c.Id)
                .FirstOrDefaultAsync(cancellationToken);

        /// <summary>
        /// The latest logged move of each of <paramref name="articleIds"/> that has one. Reads the moves of
        /// those articles only (a list page holds at most 100) and picks the latest per article in memory.
        /// </summary>
        public async Task<Dictionary<int, ArticleStatusChange>> GetLatestStatusChangesAsync(
            IReadOnlyCollection<int> articleIds, CancellationToken cancellationToken = default)
        {
            if (articleIds.Count == 0)
            {
                return new Dictionary<int, ArticleStatusChange>();
            }

            var changes = await _context.ArticleStatusChanges
                .AsNoTracking()
                .Include(c => c.ChangedBy)
                .Where(c => articleIds.Contains(c.ArticleId))
                .ToListAsync(cancellationToken);
            return changes
                .GroupBy(c => c.ArticleId)
                .ToDictionary(
                    group => group.Key,
                    group => group.OrderByDescending(c => c.ChangedAt).ThenByDescending(c => c.Id).First());
        }

        /// <summary>
        /// Every article waiting for review, whatever its parent's status: the InReview ones and the edits
        /// of Published ones not yet decided (A-04b, #253) — submitted longest ago first (an edit by its
        /// first revision after the published one), those without a logged submission by their last save.
        /// A returned edit is logged as Published → Published with the newest revision's number, which
        /// takes it out of the queue until the next save.
        /// </summary>
        public async Task<List<ArticleReviewQueueRow>> GetReviewQueueAsync(string? locale, CancellationToken cancellationToken = default)
        {
            var rows = await _dbSet
                .AsNoTracking()
                .Where(article => locale == null || article.Locale == locale)
                .Select(article => new
                {
                    Article = article,
                    PublishedNumber = article.PublishedRevision == null ? null : (int?)article.PublishedRevision.Number,
                    LatestNumber = _context.ArticleRevisions
                        .Where(r => r.ArticleId == article.Id)
                        .Max(r => (int?)r.Number) ?? 0,
                })
                .Where(row => row.Article.Status == ArticleStatus.InReview
                    || (row.Article.Status == ArticleStatus.Published
                        && row.PublishedNumber != null
                        && row.LatestNumber > row.PublishedNumber
                        && !_context.ArticleStatusChanges.Any(change =>
                            change.ArticleId == row.Article.Id
                            && change.FromStatus == ArticleStatus.Published
                            && change.ToStatus == ArticleStatus.Published
                            && change.RevisionNumber == row.LatestNumber)))
                .Select(row => new ArticleReviewQueueRow(
                    row.Article.Id,
                    row.Article.Title,
                    row.Article.Slug,
                    row.Article.Locale,
                    row.Article.AuthorId,
                    row.Article.Author == null ? null : row.Article.Author.DisplayName,
                    row.Article.UpdatedAt,
                    row.Article.PublishedAt,
                    row.Article.Status == ArticleStatus.Published
                        ? _context.ArticleRevisions
                            .Where(r => r.ArticleId == row.Article.Id && r.Number > row.PublishedNumber)
                            .Min(r => (DateTime?)r.CreatedAt)
                        : _context.ArticleStatusChanges
                            .Where(c => c.ArticleId == row.Article.Id && c.ToStatus == ArticleStatus.InReview)
                            .Max(c => (DateTime?)c.ChangedAt),
                    row.LatestNumber,
                    row.PublishedNumber,
                    row.Article.Status == ArticleStatus.Published))
                .ToListAsync(cancellationToken);

            return rows
                .OrderBy(row => row.SubmittedAt ?? row.UpdatedAt)
                .ThenBy(row => row.Id)
                .ToList();
        }

        /// <summary>The article's revisions, newest first, with their authors.</summary>
        public Task<List<ArticleRevision>> GetRevisionsAsync(int articleId, CancellationToken cancellationToken = default)
            => _context.ArticleRevisions
                .AsNoTracking()
                .Include(r => r.Author)
                .Where(r => r.ArticleId == articleId)
                .OrderByDescending(r => r.Number)
                .ToListAsync(cancellationToken);

        public Task<ArticleRevision?> GetRevisionAsync(int articleId, int number, CancellationToken cancellationToken = default)
            => _context.ArticleRevisions
                .AsNoTracking()
                .Include(r => r.Author)
                .FirstOrDefaultAsync(r => r.ArticleId == articleId && r.Number == number, cancellationToken);
    }
}
