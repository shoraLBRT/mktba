using System.Globalization;
using System.Net.Mail;
using Microsoft.EntityFrameworkCore;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services.Feedback;

/// <summary>
/// The admin's feedback inbox (F-04, #163): the list with filters, one message with its contact, and
/// an answer by email to a contact that is an email address. The issue state shown is the one the
/// delivery worker last read from GitHub (<see cref="FeedbackDeliveryService.RefreshIssueStatusesAsync"/>);
/// nothing here calls GitHub. An answer is queued in <see cref="FeedbackReply"/> and sent by
/// <see cref="FeedbackReplyEmailService"/>; the queueing is one audit entry, in the same save.
/// </summary>
public sealed class FeedbackAdminService
{
    public const int DefaultPageSize = 50;
    public const int MaxPageSize = 100;
    public const int ExcerptLength = 200;

    private readonly MktbaDbContext _db;
    private readonly AuditLogRepository _auditLog;
    private readonly TimeProvider _clock;

    public FeedbackAdminService(MktbaDbContext db, AuditLogRepository auditLog, TimeProvider clock)
    {
        _db = db;
        _auditLog = auditLog;
        _clock = clock;
    }

    /// <summary>
    /// Newest first. <paramref name="from"/> and <paramref name="to"/> are days (UTC), both included;
    /// <paramref name="search"/> looks in the text and the contact, case-insensitively, and a number
    /// also finds the message with that number.
    /// </summary>
    public async Task<FeedbackPageDto> ListAsync(
        FeedbackType? type,
        FeedbackStatusFilter? status,
        DateOnly? from,
        DateOnly? to,
        string? search,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        page = Math.Max(1, page);
        pageSize = pageSize <= 0 ? DefaultPageSize : Math.Min(pageSize, MaxPageSize);
        var query = _db.FeedbackMessages.AsNoTracking();
        if (type is { } wantedType)
        {
            query = query.Where(f => f.Type == wantedType);
        }

        query = status switch
        {
            FeedbackStatusFilter.Pending => query.Where(f => f.DeliveryState == FeedbackDeliveryState.Pending),
            FeedbackStatusFilter.Failed => query.Where(f => f.DeliveryState == FeedbackDeliveryState.Failed),
            FeedbackStatusFilter.Open => query.Where(f => f.DeliveryState == FeedbackDeliveryState.Delivered
                && (f.IssueState == null || f.IssueState == FeedbackIssueState.Open)),
            FeedbackStatusFilter.Closed => query.Where(f => f.DeliveryState == FeedbackDeliveryState.Delivered && f.IssueState == FeedbackIssueState.Closed),
            FeedbackStatusFilter.Missing => query.Where(f => f.DeliveryState == FeedbackDeliveryState.Delivered && f.IssueState == FeedbackIssueState.Missing),
            _ => query,
        };

        if (from is { } fromDay)
        {
            var start = fromDay.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            query = query.Where(f => f.CreatedAtUtc >= start);
        }

        if (to is { } toDay && toDay < DateOnly.MaxValue)
        {
            var end = toDay.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            query = query.Where(f => f.CreatedAtUtc < end);
        }

        var needle = search?.Trim().ToLowerInvariant();
        if (!string.IsNullOrEmpty(needle))
        {
            var number = int.TryParse(needle.TrimStart('#'), NumberStyles.None, CultureInfo.InvariantCulture, out var parsed) ? parsed : (int?)null;
            query = query.Where(f => f.Text.ToLower().Contains(needle)
                || (f.Contact != null && f.Contact.ToLower().Contains(needle))
                || (number != null && f.Id == number));
        }

        var total = await query.CountAsync(cancellationToken);
        var rows = await query
            .OrderByDescending(f => f.CreatedAtUtc).ThenByDescending(f => f.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(f => new
            {
                f.Id,
                f.Type,
                Excerpt = f.Text.Length > ExcerptLength ? f.Text.Substring(0, ExcerptLength + 1) : f.Text,
                f.CreatedAtUtc,
                f.DeliveryState,
                f.GitHubIssueNumber,
                f.GitHubIssueUrl,
                f.IssueState,
                HasContact = f.Contact != null,
                ReplyCount = f.Replies.Count,
            })
            .ToListAsync(cancellationToken);
        var items = rows.Select(row => new FeedbackListItemDto(
                row.Id,
                row.Type,
                Excerpt(row.Excerpt),
                DateTime.SpecifyKind(row.CreatedAtUtc, DateTimeKind.Utc),
                row.DeliveryState,
                row.GitHubIssueNumber,
                row.GitHubIssueUrl,
                row.IssueState,
                row.HasContact,
                row.ReplyCount))
            .ToList();
        return new FeedbackPageDto(total, page, pageSize, items);
    }

    /// <exception cref="NotFoundException">feedback_not_found.</exception>
    public async Task<FeedbackDetailDto> GetAsync(int id, CancellationToken cancellationToken = default)
    {
        var message = await _db.FeedbackMessages.AsNoTracking()
            .Include(f => f.Article)
            .Include(f => f.Replies).ThenInclude(r => r.Author)
            .AsSplitQuery()
            .FirstOrDefaultAsync(f => f.Id == id, cancellationToken)
            ?? throw new NotFoundException(AppErrors.FeedbackNotFound);
        var place = await PlaceAsync(message, cancellationToken);
        return new FeedbackDetailDto(
            message.Id,
            message.Type,
            message.Text,
            message.Contact,
            EmailOf(message.Contact) is not null,
            message.PageUrl,
            message.Article is { } article ? new FeedbackArticleDto(article.Id, article.Title, article.Status) : null,
            message.Mazhab,
            place,
            message.Quote,
            Utc(message.CreatedAtUtc),
            message.DeliveryState,
            message.Attempts,
            message.LastError,
            UtcOrNull(message.DeliveredAtUtc),
            message.GitHubIssueNumber,
            message.GitHubIssueUrl,
            message.IssueState,
            message.IssueLabels?.Split('\n', StringSplitOptions.RemoveEmptyEntries) ?? [],
            UtcOrNull(message.IssueCheckedAtUtc),
            message.Replies.OrderBy(r => r.CreatedAtUtc).ThenBy(r => r.Id).Select(ToDto).ToList());
    }

    /// <summary>The F-05 block of the message; a dangling id (the block is gone) counts as none.</summary>
    private async Task<FeedbackPlaceDto?> PlaceAsync(FeedbackMessage message, CancellationToken cancellationToken)
    {
        if (message.ParagraphId is not int paragraphId
            || !await _db.Paragraphs.AnyAsync(p => p.Id == paragraphId && p.ArticleId == message.ArticleId, cancellationToken))
        {
            return null;
        }

        var opinionId = message.OpinionId is int id
            && await _db.Opinions.AnyAsync(o => o.Id == id && o.ParagraphId == paragraphId, cancellationToken)
                ? message.OpinionId
                : null;
        var schools = opinionId is int opinion
            ? await _db.OpinionSchools.AsNoTracking()
                .Where(os => os.OpinionId == opinion)
                .OrderBy(os => os.School.Name)
                .Select(os => os.School.Name)
                .ToListAsync(cancellationToken)
            : [];
        var href = message.Article is { Status: ArticleStatus.Published } article
            ? FeedbackIssueFormatter.ParagraphLink(article.Locale, article.Slug, paragraphId, siteUrl: null)
            : null;
        return new FeedbackPlaceDto(paragraphId, opinionId, schools.Count > 0 ? string.Join(", ", schools) : null, href);
    }

    /// <summary>Queues an answer to the message's contact and logs it (<see cref="AuditAction.FeedbackReplied"/>).</summary>
    /// <exception cref="ValidationException">feedback_reply_text_required, feedback_reply_text_too_long.</exception>
    /// <exception cref="NotFoundException">feedback_not_found.</exception>
    /// <exception cref="ConflictException">feedback_contact_not_email: no contact, or not an email address.</exception>
    public async Task<FeedbackReplyDto> ReplyAsync(int id, FeedbackReplyCreateDto request, int? actorId, CancellationToken cancellationToken = default)
    {
        var text = FeedbackService.Clean(request.Text, keepLineBreaks: true)
            ?? throw new ValidationException(AppErrors.FeedbackReplyTextRequired);
        if (text.Length > FeedbackReply.TextMaxLength)
        {
            throw new ValidationException(AppErrors.FeedbackReplyTextTooLong(FeedbackReply.TextMaxLength));
        }

        var message = await _db.FeedbackMessages.FirstOrDefaultAsync(f => f.Id == id, cancellationToken)
            ?? throw new NotFoundException(AppErrors.FeedbackNotFound);
        if (EmailOf(message.Contact) is null)
        {
            throw new ConflictException(AppErrors.FeedbackContactNotEmail);
        }

        var now = _clock.GetUtcNow().UtcDateTime;
        var reply = new FeedbackReply
        {
            FeedbackMessageId = message.Id,
            AuthorId = actorId,
            Text = text,
            CreatedAtUtc = now,
            NextAttemptAt = now,
        };
        _db.FeedbackReplies.Add(reply);
        _auditLog.Add(DirectoryAudit.Entry(AuditAction.FeedbackReplied, actorId, now, message.Id.ToString(CultureInfo.InvariantCulture)));
        await _db.SaveChangesAsync(cancellationToken);

        reply.Author ??= actorId is { } authorId ? await _db.Users.FindAsync([authorId], cancellationToken) : null;
        return ToDto(reply);
    }

    /// <summary>
    /// The contact as an address to write to, when it is exactly one plain email address (no display
    /// name, nothing around it); else null, and the admin contacts the visitor by hand.
    /// </summary>
    public static string? EmailOf(string? contact)
    {
        var value = contact?.Trim();
        if (string.IsNullOrEmpty(value) || value.Length > 320)
        {
            return null;
        }

        return MailAddress.TryCreate(value, out var address)
            && string.Equals(address.Address, value, StringComparison.OrdinalIgnoreCase)
            && address.DisplayName.Length == 0
                ? address.Address
                : null;
    }

    private static FeedbackReplyDto ToDto(FeedbackReply reply) => new(
        reply.Id,
        reply.Text,
        Utc(reply.CreatedAtUtc),
        reply.Author is null ? null : string.IsNullOrWhiteSpace(reply.Author.DisplayName) ? reply.Author.Email : reply.Author.DisplayName,
        reply.State,
        UtcOrNull(reply.SentAt),
        reply.LastError);

    private static string Excerpt(string start)
        => start.Length > ExcerptLength ? string.Concat(start.AsSpan(0, ExcerptLength - 1), "…") : start;

    private static DateTime Utc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);

    private static DateTime? UtcOrNull(DateTime? value) => value is null ? null : Utc(value.Value);
}
