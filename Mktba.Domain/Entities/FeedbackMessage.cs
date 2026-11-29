namespace Mktba.Domain.Entities;

/// <summary>
/// One anonymous message from a visitor (F-02, #67). The row is both the record and the delivery
/// queue: a background worker turns every <see cref="FeedbackDeliveryState.Pending"/> row into an
/// issue in the project's GitHub repository. Decision D9 (#37): the repository is public, so
/// <see cref="Contact"/> never leaves the database; the issue only says whether one was left and
/// carries the row's <see cref="Id"/> to find it by.
/// </summary>
public class FeedbackMessage
{
    public const int TextMaxLength = 4000;
    public const int ContactMaxLength = 200;
    public const int PageUrlMaxLength = 2048;
    public const int MazhabMaxLength = 64;

    /// <summary>Longest stored quote (F-05): a longer selection is cut, not refused.</summary>
    public const int QuoteMaxLength = 300;
    public const int LastErrorMaxLength = 1000;
    public const int IssueUrlMaxLength = 512;
    public const int IssueLabelsMaxLength = 1000;

    public int Id { get; set; }

    /// <summary>
    /// Random key written into the issue body as a hidden marker, so a retry can recognise an issue
    /// an earlier, interrupted attempt already created.
    /// </summary>
    public Guid DeliveryKey { get; set; }

    public FeedbackType Type { get; set; }

    /// <summary>The visitor's text, trimmed.</summary>
    public string Text { get; set; } = string.Empty;

    /// <summary>How to reach the visitor, if they chose to say (free text). Never sent to GitHub.</summary>
    public string? Contact { get; set; }

    /// <summary>The page the visitor was on: an absolute http(s) URL or a site-relative path.</summary>
    public string? PageUrl { get; set; }

    /// <summary>The article the message is about, if any; cleared when the article is deleted.</summary>
    public int? ArticleId { get; set; }

    public Article? Article { get; set; }

    /// <summary>Slug of the canonical school the visitor had chosen, if any.</summary>
    public string? Mazhab { get; set; }

    /// <summary>
    /// The paragraph (block) of <see cref="ArticleId"/> the message is about (F-05, #164); null when
    /// the message is about the article as a whole, or once the block is deleted (SetNull).
    /// </summary>
    public int? ParagraphId { get; set; }

    public Paragraph? Paragraph { get; set; }

    /// <summary>
    /// The opinion of that block the reader was reading, when the block has several; null for a
    /// plain paragraph, a message about the whole block, or once the opinion is deleted (SetNull).
    /// </summary>
    public int? OpinionId { get; set; }

    public Opinion? Opinion { get; set; }

    /// <summary>The text the reader had selected in the article, as plain text (≤ <see cref="QuoteMaxLength"/>).</summary>
    public string? Quote { get; set; }

    public DateTime CreatedAtUtc { get; set; }

    public FeedbackDeliveryState DeliveryState { get; set; }

    /// <summary>
    /// Delivery attempts started. A concurrency token: an attempt begins by incrementing it, so two
    /// workers cannot take the same row at once.
    /// </summary>
    public int Attempts { get; set; }

    /// <summary>A pending row is not tried before this moment.</summary>
    public DateTime NextAttemptAtUtc { get; set; }

    public DateTime? LastAttemptAtUtc { get; set; }

    /// <summary>Why the last attempt failed (no secrets: status codes and GitHub's message); null after a success.</summary>
    public string? LastError { get; set; }

    public DateTime? DeliveredAtUtc { get; set; }

    public int? GitHubIssueNumber { get; set; }

    public string? GitHubIssueUrl { get; set; }

    /// <summary>
    /// The issue's state as GitHub last reported it (F-04, #163); null until the first check after
    /// delivery. Refreshed by the delivery worker, never on a page view.
    /// </summary>
    public FeedbackIssueState? IssueState { get; set; }

    /// <summary>The issue's labels at the last check, one per line; null when it had none or was not checked yet.</summary>
    public string? IssueLabels { get; set; }

    /// <summary>When <see cref="IssueState"/> was last asked for.</summary>
    public DateTime? IssueCheckedAtUtc { get; set; }

    /// <summary>The admins' answers to the contact the visitor left (F-04, #163).</summary>
    public List<FeedbackReply> Replies { get; set; } = [];
}

/// <summary>The state of a message's issue in GitHub (F-04, #163). Stored by name.</summary>
public enum FeedbackIssueState
{
    Open = 1,
    Closed = 2,

    /// <summary>GitHub no longer has the issue (deleted, or the app lost access to it).</summary>
    Missing = 3,
}

/// <summary>What the message is about. Values start at 1, so a request without a type is not read as one.</summary>
public enum FeedbackType
{
    /// <summary>A mistake in an article.</summary>
    ArticleError = 1,

    /// <summary>Something on the site does not work.</summary>
    SiteProblem = 2,

    /// <summary>A suggestion.</summary>
    Idea = 3,
}

public enum FeedbackDeliveryState
{
    /// <summary>
    /// Waiting for an issue: just received, GitHub was unreachable or refused the app's credentials
    /// (retried with a growing delay, without a limit), or the GitHub App is not configured at all
    /// (nothing is attempted until it is).
    /// </summary>
    Pending,

    /// <summary>The issue exists (<see cref="FeedbackMessage.GitHubIssueNumber"/>).</summary>
    Delivered,

    /// <summary>GitHub rejected this message itself as invalid; it is not retried and needs a person.</summary>
    Failed,
}
