namespace Mktba.Domain.Entities;

/// <summary>
/// An admin's answer to a feedback message whose contact is an email address (F-04, #163). The row is
/// also the outbox: the email worker sends it to <see cref="FeedbackMessage.Contact"/> with the same
/// retries as the notification emails. The address is read from the message when the email is sent and
/// is not copied here.
/// </summary>
public class FeedbackReply
{
    public const int TextMaxLength = 4000;
    public const int LastErrorMaxLength = 500;

    public int Id { get; set; }

    public int FeedbackMessageId { get; set; }

    public FeedbackMessage FeedbackMessage { get; set; } = null!;

    /// <summary>The admin who wrote it; cleared when that account is deleted.</summary>
    public int? AuthorId { get; set; }

    public User? Author { get; set; }

    /// <summary>The answer as typed, trimmed: plain text.</summary>
    public string Text { get; set; } = string.Empty;

    public DateTime CreatedAtUtc { get; set; }

    public EmailDeliveryState State { get; set; } = EmailDeliveryState.Pending;

    /// <summary>Send attempts started; a concurrency token, as on the other outboxes.</summary>
    public int Attempts { get; set; }

    public DateTime NextAttemptAt { get; set; }

    public DateTime? LastAttemptAt { get; set; }

    public DateTime? SentAt { get; set; }

    /// <summary>Why the last attempt failed (no address, no text); null after a success.</summary>
    public string? LastError { get; set; }
}
