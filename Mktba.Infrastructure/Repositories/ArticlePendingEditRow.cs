namespace Mktba.Infrastructure.Repositories
{
    /// <summary>The edit of a Published article waiting for review (A-04b, #253).</summary>
    /// <param name="LatestRevisionId">The newest revision: what approval publishes.</param>
    /// <param name="LatestRevisionNumber">Its number.</param>
    /// <param name="LatestAuthorId">Who saved it.</param>
    /// <param name="PublishedRevisionId">The revision readers are served.</param>
    /// <param name="PublishedRevisionNumber">Its number.</param>
    /// <param name="ReturnedAt">When a reviewer returned the newest revision; null while it waits for review.</param>
    /// <param name="ReturnedByDisplayName">Who returned it.</param>
    /// <param name="ReturnComment">The reviewer's comment on the return.</param>
    public sealed record ArticlePendingEditRow(
        int LatestRevisionId,
        int LatestRevisionNumber,
        int? LatestAuthorId,
        int PublishedRevisionId,
        int PublishedRevisionNumber,
        DateTime? ReturnedAt,
        string? ReturnedByDisplayName,
        string? ReturnComment);
}
