using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services.Email;
using Mktba.Application.Services.Notifications;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Application.Services.Feedback;

/// <summary>
/// Sends the admins' answers to feedback (F-04, #163) waiting in <see cref="FeedbackReply"/>, the way
/// <see cref="NotificationEmailService"/> sends notifications: <see cref="FeedbackReply.Attempts"/> is a
/// concurrency token incremented and saved before the server is called, a temporary failure leaves the
/// email pending with a doubling delay and ends the run, a refusal or the last attempt makes it
/// <c>Failed</c>. The address is the message's contact at the time of sending; a contact that is no
/// longer an address fails the reply without a send. Logs name the reply's and the message's ids,
/// never the address or the text.
/// </summary>
public sealed class FeedbackReplyEmailService
{
    /// <summary>How much of the visitor's own message the email quotes.</summary>
    public const int QuoteLength = 500;

    private readonly MktbaDbContext _db;
    private readonly IEmailSender _sender;
    private readonly EmailOptions _options;
    private readonly TimeProvider _clock;
    private readonly ILogger<FeedbackReplyEmailService> _logger;

    public FeedbackReplyEmailService(
        MktbaDbContext db,
        IEmailSender sender,
        IOptions<EmailOptions> options,
        TimeProvider clock,
        ILogger<FeedbackReplyEmailService> logger)
    {
        _db = db;
        _sender = sender;
        _options = options.Value;
        _clock = clock;
        _logger = logger;
    }

    /// <summary>Tries every pending answer whose time has come, the longest-waiting first, up to the batch size.</summary>
    public async Task<NotificationEmailRun> SendDueAsync(CancellationToken cancellationToken = default)
    {
        var now = _clock.GetUtcNow().UtcDateTime;
        var dueIds = await _db.FeedbackReplies.AsNoTracking()
            .Where(reply => reply.State == EmailDeliveryState.Pending && reply.NextAttemptAt <= now)
            .OrderBy(reply => reply.NextAttemptAt).ThenBy(reply => reply.Id)
            .Select(reply => reply.Id)
            .Take(Math.Max(1, _options.Delivery.BatchSize))
            .ToListAsync(cancellationToken);
        var sent = 0;
        foreach (var id in dueIds)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var outcome = await SendAsync(id, cancellationToken);
            _db.ChangeTracker.Clear();
            if (outcome == Outcome.Sent)
            {
                sent++;
            }
            else if (outcome == Outcome.ServerUnavailable)
            {
                return new NotificationEmailRun(sent, true);
            }
        }

        return new NotificationEmailRun(sent, false);
    }

    private async Task<Outcome> SendAsync(int id, CancellationToken cancellationToken)
    {
        var reply = await _db.FeedbackReplies.Include(candidate => candidate.FeedbackMessage)
            .FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        if (reply is null || reply.State != EmailDeliveryState.Pending)
        {
            return Outcome.Skipped;
        }

        var address = FeedbackAdminService.EmailOf(reply.FeedbackMessage.Contact);
        if (address is null)
        {
            reply.State = EmailDeliveryState.Failed;
            reply.LastError = "The contact is not an email address.";
            await _db.SaveChangesAsync(CancellationToken.None);
            return Outcome.Failed;
        }

        var now = _clock.GetUtcNow().UtcDateTime;
        reply.Attempts++;
        reply.LastAttemptAt = now;
        reply.NextAttemptAt = now + _options.Delivery.RetryDelay(reply.Attempts);
        try
        {
            await _db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Outcome.Skipped;
        }

        var outcome = Outcome.Sent;
        try
        {
            await _sender.SendAsync(
                new EmailMessage(address, null, Subject(_options), Body(reply.FeedbackMessage, reply.Text, _options)),
                cancellationToken);
            reply.State = EmailDeliveryState.Sent;
            reply.SentAt = _clock.GetUtcNow().UtcDateTime;
            reply.LastError = null;
        }
        catch (EmailSendException exception)
        {
            reply.LastError = exception.Message.Length > FeedbackReply.LastErrorMaxLength
                ? exception.Message[..FeedbackReply.LastErrorMaxLength]
                : exception.Message;
            outcome = exception.Permanent ? Outcome.Failed : Outcome.ServerUnavailable;
            if (exception.Permanent || reply.Attempts >= Math.Max(1, _options.Delivery.MaxAttempts))
            {
                reply.State = EmailDeliveryState.Failed;
                _logger.LogError(
                    "Feedback reply {ReplyId} (feedback {FeedbackId}) was given up after attempt {Attempt}: {Error}",
                    reply.Id, reply.FeedbackMessageId, reply.Attempts, exception.Message);
            }
            else
            {
                _logger.LogWarning(
                    "Feedback reply {ReplyId} (feedback {FeedbackId}) was not sent (attempt {Attempt}), next try at {NextAttemptAt:o}: {Error}",
                    reply.Id, reply.FeedbackMessageId, reply.Attempts, reply.NextAttemptAt, exception.Message);
            }
        }

        // Not cancellable: once the server has answered, the answer must reach the row.
        await _db.SaveChangesAsync(CancellationToken.None);
        return outcome;
    }

    /// <summary>The subject names neither the visitor nor the message, so the log line of <c>LogEmailSender</c> says nothing private.</summary>
    public static string Subject(EmailOptions options) => $"Ответ на ваше обращение — {options.SiteName}";

    /// <summary>Plain text in Russian: the answer, then the start of the visitor's own message for context.</summary>
    public static string Body(FeedbackMessage message, string replyText, EmailOptions options)
    {
        var text = new StringBuilder();
        text.Append("Здравствуйте!\n\n");
        text.Append(replyText).Append("\n\n");
        text.Append("Вы писали нам ")
            .Append(message.CreatedAtUtc.ToString("d MMMM yyyy", CultureInfo.GetCultureInfo("ru-RU")))
            .Append(" (обращение № ").Append(message.Id.ToString(CultureInfo.InvariantCulture)).Append("):\n");
        var quoted = message.Text.Length > QuoteLength ? string.Concat(message.Text.AsSpan(0, QuoteLength - 1), "…") : message.Text;
        foreach (var line in quoted.Split('\n'))
        {
            text.Append("> ").Append(line).Append('\n');
        }

        text.Append("\n— ").Append(options.SiteName);
        if (options.SiteBaseUrl is { } site)
        {
            text.Append(", ").Append(site);
        }

        text.Append('\n');
        return text.ToString();
    }

    private enum Outcome
    {
        Sent,
        Skipped,
        Failed,
        ServerUnavailable,
    }
}
