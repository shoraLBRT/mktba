using Microsoft.EntityFrameworkCore;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Infrastructure.Repositories
{
    public class ParagraphRepository : GenericRepository<Paragraph>
    {
        public ParagraphRepository(MktbaDbContext context) : base(context) { }

        /// <summary>
        /// Counts a paragraph write as a change of the article (<see cref="Article.Version"/>, E-16): a
        /// later editor save based on the version before it is refused. Saved with the paragraph.
        /// </summary>
        public async Task BumpArticleVersionAsync(int articleId)
        {
            if (await _context.Articles.FindAsync(articleId) is { } article)
            {
                article.Version++;
            }
        }

        /// <summary>The article, trashed or not, tracked with its <see cref="Article.OutgoingLinks"/> (O-11, #155).</summary>
        public Task<Article?> GetArticleWithLinksAsync(int articleId, CancellationToken cancellationToken = default)
            => _context.Articles
                .IgnoreQueryFilters()
                .Include(article => article.OutgoingLinks)
                .FirstOrDefaultAsync(article => article.Id == articleId, cancellationToken);

        /// <summary>The Markdown of every opinion of the article, as stored.</summary>
        public Task<List<string>> GetOpinionContentsAsync(int articleId, CancellationToken cancellationToken = default)
            => _context.Opinions
                .AsNoTracking()
                .Where(opinion => opinion.Paragraph.ArticleId == articleId)
                .OrderBy(opinion => opinion.Paragraph.Order)
                .ThenBy(opinion => opinion.Id)
                .Select(opinion => opinion.Content)
                .ToListAsync(cancellationToken);

        public Task<List<Paragraph>> GetParagraphsByArticleAsync(int articleId, CancellationToken cancellationToken = default)
            => _dbSet
                .Where(p => p.ArticleId == articleId)
                .Include(p => p.Opinions)
                    .ThenInclude(o => o.OpinionSchools)
                .Include(p => p.Opinions)
                    .ThenInclude(o => o.Sources)
                .ToListAsync(cancellationToken);

        /// <summary>Which of <paramref name="sourceIds"/> are in the directory of sources.</summary>
        public async Task<HashSet<int>> GetExistingSourceIdsAsync(IReadOnlyCollection<int> sourceIds, CancellationToken cancellationToken = default)
            => (await _context.Sources
                .Where(s => sourceIds.Contains(s.Id))
                .Select(s => s.Id)
                .ToListAsync(cancellationToken)).ToHashSet();

        public Task<int> CountAsync(CancellationToken cancellationToken = default)
            => _dbSet.CountAsync(cancellationToken);

        public Task DeleteAllAsync(CancellationToken cancellationToken = default)
            => _dbSet.ExecuteDeleteAsync(cancellationToken);
    }
}
