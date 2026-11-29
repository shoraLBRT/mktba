using Microsoft.EntityFrameworkCore;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Infrastructure.Repositories;

public class FeedbackRepository : GenericRepository<FeedbackMessage>
{
    public FeedbackRepository(MktbaDbContext context) : base(context) { }

    public Task<bool> ArticleExistsAsync(int articleId, CancellationToken cancellationToken = default)
        => _context.Articles.AnyAsync(a => a.Id == articleId, cancellationToken);

    /// <summary>Whether the paragraph is one of the article's (F-05).</summary>
    public Task<bool> ParagraphBelongsToArticleAsync(int paragraphId, int articleId, CancellationToken cancellationToken = default)
        => _context.Paragraphs.AnyAsync(p => p.Id == paragraphId && p.ArticleId == articleId, cancellationToken);

    /// <summary>Whether the opinion is one of the paragraph's (F-05).</summary>
    public Task<bool> OpinionBelongsToParagraphAsync(int opinionId, int paragraphId, CancellationToken cancellationToken = default)
        => _context.Opinions.AnyAsync(o => o.Id == opinionId && o.ParagraphId == paragraphId, cancellationToken);

    /// <summary>Names of the opinion's schools in a stable order (F-05); empty when it has none or is gone.</summary>
    public Task<List<string>> GetOpinionSchoolNamesAsync(int opinionId, CancellationToken cancellationToken = default)
        => _context.OpinionSchools.AsNoTracking()
            .Where(os => os.OpinionId == opinionId)
            .OrderBy(os => os.School.Name)
            .Select(os => os.School.Name)
            .ToListAsync(cancellationToken);

    public Task<bool> SystemSchoolExistsAsync(string slug, CancellationToken cancellationToken = default)
        => _context.Schools.AnyAsync(s => s.IsSystem && s.Slug == slug, cancellationToken);

    /// <summary>The highest message number so far; zero when there are none.</summary>
    public async Task<int> GetLastIdAsync(CancellationToken cancellationToken = default)
        => await _dbSet.AsNoTracking().OrderByDescending(f => f.Id).Select(f => f.Id).FirstOrDefaultAsync(cancellationToken);

    /// <summary>
    /// When the <paramref name="count"/>-th newest message arrived, or null when there are fewer:
    /// at most <paramref name="count"/> rows are read, by the primary key, however long the table is.
    /// </summary>
    public async Task<DateTime?> GetArrivalOfNthNewestAsync(int count, CancellationToken cancellationToken = default)
        => await _dbSet.AsNoTracking()
            .OrderByDescending(f => f.Id)
            .Skip(count - 1)
            .Select(f => (DateTime?)f.CreatedAtUtc)
            .FirstOrDefaultAsync(cancellationToken);

    /// <summary>Ids of the pending messages whose next attempt is due, the longest-waiting first.</summary>
    public Task<List<int>> GetDueIdsAsync(DateTime nowUtc, int limit, CancellationToken cancellationToken = default)
        => _dbSet.AsNoTracking()
            .Where(f => f.DeliveryState == FeedbackDeliveryState.Pending && f.NextAttemptAtUtc <= nowUtc)
            .OrderBy(f => f.NextAttemptAtUtc)
            .ThenBy(f => f.Id)
            .Select(f => f.Id)
            .Take(limit)
            .ToListAsync(cancellationToken);

    /// <summary>
    /// Ids of the delivered messages whose issue state is due for a check (F-04, #163): never checked,
    /// an open issue checked before <paramref name="openCutoffUtc"/>, a closed or missing one before
    /// <paramref name="closedCutoffUtc"/>; never checked first, then the oldest check.
    /// </summary>
    public Task<List<int>> GetStatusDueIdsAsync(DateTime openCutoffUtc, DateTime closedCutoffUtc, int limit, CancellationToken cancellationToken = default)
        => _dbSet.AsNoTracking()
            .Where(f => f.DeliveryState == FeedbackDeliveryState.Delivered && f.GitHubIssueNumber != null)
            .Where(f => f.IssueCheckedAtUtc == null
                || (f.IssueState == FeedbackIssueState.Open && f.IssueCheckedAtUtc <= openCutoffUtc)
                || (f.IssueState != FeedbackIssueState.Open && f.IssueCheckedAtUtc <= closedCutoffUtc))
            .OrderBy(f => f.IssueCheckedAtUtc != null)
            .ThenBy(f => f.IssueCheckedAtUtc)
            .ThenBy(f => f.Id)
            .Select(f => f.Id)
            .Take(limit)
            .ToListAsync(cancellationToken);

    /// <summary>The message, tracked, without its relations.</summary>
    public Task<FeedbackMessage?> GetTrackedAsync(int id, CancellationToken cancellationToken = default)
        => _dbSet.FirstOrDefaultAsync(f => f.Id == id, cancellationToken);

    /// <summary>The message, tracked, with its article.</summary>
    public Task<FeedbackMessage?> GetForDeliveryAsync(int id, CancellationToken cancellationToken = default)
        => _dbSet.Include(f => f.Article).FirstOrDefaultAsync(f => f.Id == id, cancellationToken);

    /// <summary>Russian name of the canonical school with this slug, or null.</summary>
    public Task<string?> FindSystemSchoolNameAsync(string slug, CancellationToken cancellationToken = default)
        => _context.Schools.AsNoTracking()
            .Where(s => s.IsSystem && s.Slug == slug)
            .Select(s => s.Name)
            .FirstOrDefaultAsync(cancellationToken);

    public Task SaveChangesAsync(CancellationToken cancellationToken)
        => _context.SaveChangesAsync(cancellationToken);

    /// <summary>Forgets every tracked entity, so a failed save does not ride along with the next one.</summary>
    public void ClearTracking() => _context.ChangeTracker.Clear();
}
