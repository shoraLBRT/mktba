using Mktba.Domain.Entities;

namespace Mktba.Application.DTOs
{
    /// <summary>
    /// What a message is waiting for (F-04, #163), for the admin's filter: <c>Pending</c> and <c>Failed</c>
    /// are delivery states (no issue yet); <c>Open</c>, <c>Closed</c> and <c>Missing</c> are the issue's
    /// state as last read from GitHub — a delivered message whose issue was not read yet counts as open.
    /// </summary>
    public enum FeedbackStatusFilter
    {
        Pending = 1,
        Failed = 2,
        Open = 3,
        Closed = 4,
        Missing = 5,
    }

    /// <summary>One message in the admin's list. The contact is not in it, only whether there is one.</summary>
    /// <param name="Excerpt">The start of the text, at most 200 characters.</param>
    /// <param name="IssueState">Null until GitHub was asked after the delivery.</param>
    public record FeedbackListItemDto(
        int Id,
        FeedbackType Type,
        string Excerpt,
        DateTime CreatedAt,
        FeedbackDeliveryState DeliveryState,
        int? IssueNumber,
        string? IssueUrl,
        FeedbackIssueState? IssueState,
        bool HasContact,
        int ReplyCount);

    public record FeedbackPageDto(int Total, int Page, int PageSize, IReadOnlyList<FeedbackListItemDto> Items);

    /// <summary>The article a message is about, as it is now.</summary>
    public record FeedbackArticleDto(int Id, string Title, ArticleStatus Status);

    /// <summary>An answer to a message and how its email went.</summary>
    /// <param name="AuthorName">The admin's display name, else their email; null once the account is deleted.</param>
    public record FeedbackReplyDto(
        int Id,
        string Text,
        DateTime CreatedAt,
        string? AuthorName,
        EmailDeliveryState State,
        DateTime? SentAt,
        string? LastError);

    /// <summary>
    /// A message as the admin sees it (F-04, #163). <paramref name="Contact"/> is personal data: it is
    /// returned only here, to admins, and never leaves the site.
    /// </summary>
    /// <param name="ContactIsEmail">The contact is one plain email address, so the admin can answer through the site.</param>
    /// <param name="IssueLabels">The issue's labels at the last check.</param>
    /// <param name="IssueCheckedAt">When GitHub was last asked; null before the first check.</param>
    public record FeedbackDetailDto(
        int Id,
        FeedbackType Type,
        string Text,
        string? Contact,
        bool ContactIsEmail,
        string? PageUrl,
        FeedbackArticleDto? Article,
        string? Mazhab,
        DateTime CreatedAt,
        FeedbackDeliveryState DeliveryState,
        int Attempts,
        string? LastError,
        DateTime? DeliveredAt,
        int? IssueNumber,
        string? IssueUrl,
        FeedbackIssueState? IssueState,
        IReadOnlyList<string> IssueLabels,
        DateTime? IssueCheckedAt,
        IReadOnlyList<FeedbackReplyDto> Replies);

    /// <param name="Text">Plain text, required (feedback_reply_text_required), at most 4000 characters (feedback_reply_text_too_long).</param>
    public record FeedbackReplyCreateDto(string Text);
}
