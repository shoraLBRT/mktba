using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Services.Email;
using Mktba.Application.Services.Feedback;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Tests;

/// <summary>
/// F-04 (#163): the admin's feedback inbox — the issue states read from a fake tracker by the worker's
/// run, the list's filters, one message with its contact, and an answer by email through the outbox.
/// </summary>
public class FeedbackAdminTests
{
    private static readonly DateTime Start = new(2026, 11, 20, 10, 0, 0, DateTimeKind.Utc);

    private readonly MktbaDbContext _context = TestDbHelper.CreateInMemoryContext();
    private readonly FeedbackTests.FakeClock _clock = new(Start);
    private readonly StatusTracker _tracker = new();
    private readonly NotificationTests.FakeEmailSender _sender = new();

    [Fact]
    public async Task GivenDeliveredMessages_WhenStatusesAreRefreshed_ThenStateAndLabelsAreStoredAndAGoneIssueIsMissing()
    {
        var open = await AddAsync("Открытое", issue: 11);
        var closed = await AddAsync("Закрытое", issue: 12);
        var gone = await AddAsync("Удалённое", issue: 13);
        await AddAsync("Ещё не доставлено");
        _tracker.Statuses[11] = new FeedbackIssueStatus(true, ["feedback", "needs-triage"]);
        _tracker.Statuses[12] = new FeedbackIssueStatus(false, ["feedback"]);

        var run = await Delivery().RefreshIssueStatusesAsync();

        run.Should().Be(new FeedbackDeliveryRun(3, false));
        _tracker.Asked.Should().Equal(11, 12, 13);
        var rows = await _context.FeedbackMessages.AsNoTracking().ToDictionaryAsync(f => f.Id);
        rows[open].IssueState.Should().Be(FeedbackIssueState.Open);
        rows[open].IssueLabels.Should().Be("feedback\nneeds-triage");
        rows[open].IssueCheckedAtUtc.Should().Be(Start);
        rows[closed].IssueState.Should().Be(FeedbackIssueState.Closed);
        rows[gone].IssueState.Should().Be(FeedbackIssueState.Missing);
        rows[gone].IssueLabels.Should().BeNull();
    }

    [Fact]
    public async Task GivenRecentChecks_WhenRefreshedAgain_ThenOpenIssuesWaitTheIntervalAndClosedOnesADay()
    {
        await AddAsync("Открытое", issue: 11);
        await AddAsync("Закрытое", issue: 12);
        _tracker.Statuses[11] = new FeedbackIssueStatus(true, []);
        _tracker.Statuses[12] = new FeedbackIssueStatus(false, []);
        await Delivery().RefreshIssueStatusesAsync();
        _tracker.Asked.Clear();

        _clock.Advance(TimeSpan.FromMinutes(29));
        await Delivery().RefreshIssueStatusesAsync();
        _tracker.Asked.Should().BeEmpty();

        _clock.Advance(TimeSpan.FromMinutes(1));
        await Delivery().RefreshIssueStatusesAsync();
        _tracker.Asked.Should().Equal(11);

        _clock.Advance(TimeSpan.FromHours(24));
        _tracker.Asked.Clear();
        await Delivery().RefreshIssueStatusesAsync();
        _tracker.Asked.Should().Equal(12, 11);
    }

    [Fact]
    public async Task GivenTrackerUnavailable_WhenStatusesAreRefreshed_ThenTheRunStopsAndRowsKeepTheirState()
    {
        await AddAsync("Первое", issue: 11);
        await AddAsync("Второе", issue: 12);
        _tracker.Failure = new FeedbackTrackerException(FeedbackTrackerFailure.Unavailable, "GitHub get issue: HTTP 503");

        var run = await Delivery().RefreshIssueStatusesAsync();

        run.TrackerUnavailable.Should().BeTrue();
        _tracker.Asked.Should().Equal(11);
        (await _context.FeedbackMessages.AsNoTracking().AllAsync(f => f.IssueState == null && f.IssueCheckedAtUtc == null)).Should().BeTrue();
    }

    [Fact]
    public async Task GivenTrackerNotConfigured_WhenStatusesAreRefreshed_ThenNothingIsAsked()
    {
        await AddAsync("Первое", issue: 11);
        _tracker.IsConfigured = false;

        (await Delivery().RefreshIssueStatusesAsync()).Should().Be(new FeedbackDeliveryRun(0, false));
        _tracker.Asked.Should().BeEmpty();
    }

    [Fact]
    public async Task GivenMessages_WhenListedWithFilters_ThenEachFilterNarrowsTheNewestFirstList()
    {
        var idea = await AddAsync("Добавьте тёмную тему", type: FeedbackType.Idea, contact: "Reader@Example.com");
        _clock.Advance(TimeSpan.FromDays(1));
        var error = await AddAsync("Опечатка в статье", type: FeedbackType.ArticleError, issue: 21, issueState: FeedbackIssueState.Closed);
        _clock.Advance(TimeSpan.FromDays(1));
        var problem = await AddAsync("Не работает поиск", type: FeedbackType.SiteProblem, issue: 22);
        var failed = await AddAsync("Отклонено", state: FeedbackDeliveryState.Failed);

        (await ListIds()).Should().Equal(failed, problem, error, idea);
        (await ListIds(type: FeedbackType.ArticleError)).Should().Equal(error);
        (await ListIds(status: FeedbackStatusFilter.Pending)).Should().Equal(idea);
        (await ListIds(status: FeedbackStatusFilter.Failed)).Should().Equal(failed);
        (await ListIds(status: FeedbackStatusFilter.Open)).Should().Equal(problem);
        (await ListIds(status: FeedbackStatusFilter.Closed)).Should().Equal(error);
        (await ListIds(from: DateOnly.FromDateTime(Start.AddDays(1)), to: DateOnly.FromDateTime(Start.AddDays(1)))).Should().Equal(error);
        (await ListIds(search: "ПОИСК")).Should().Equal(problem);
        (await ListIds(search: "reader@example")).Should().Equal(idea);
        (await ListIds(search: $"#{error}")).Should().Equal(error);

        var page = await Admin().ListAsync(null, null, null, null, null, 2, 3);
        page.Total.Should().Be(4);
        page.Items.Select(i => i.Id).Should().Equal(idea);
        page.Items[0].HasContact.Should().BeTrue();
    }

    [Fact]
    public async Task GivenLongText_WhenListed_ThenOnlyTheStartIsShown()
    {
        await AddAsync(new string('а', 500));

        var item = (await Admin().ListAsync(null, null, null, null, null, 1, 50)).Items.Single();

        item.Excerpt.Should().HaveLength(FeedbackAdminService.ExcerptLength).And.EndWith("…");
    }

    [Theory]
    [InlineData("reader@example.com", true)]
    [InlineData("  reader@example.com ", true)]
    [InlineData("@reader_tg", false)]
    [InlineData("Reader <reader@example.com>", false)]
    [InlineData("reader@example.com, other@example.com", false)]
    [InlineData("+7 900 000-00-00", false)]
    public void GivenContact_WhenCheckedForAnAddress_ThenOnlyOnePlainEmailIsOne(string contact, bool isEmail)
        => (FeedbackAdminService.EmailOf(contact) is not null).Should().Be(isEmail);

    [Fact]
    public async Task GivenMessage_WhenOpened_ThenTheContactIssueAndLabelsAreShown()
    {
        var id = await AddAsync("Текст", contact: "@reader_tg", issue: 31, issueState: FeedbackIssueState.Open, labels: "feedback\nbug");

        var detail = await Admin().GetAsync(id);

        detail.Contact.Should().Be("@reader_tg");
        detail.ContactIsEmail.Should().BeFalse();
        detail.IssueNumber.Should().Be(31);
        detail.IssueLabels.Should().Equal("feedback", "bug");
        await FluentActions.Awaiting(() => Admin().GetAsync(id + 100)).Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task GivenEmailContact_WhenAdminReplies_ThenTheReplyIsQueuedAuditedAndSentToTheContact()
    {
        var adminId = await AddAdminAsync();
        var id = await AddAsync("Опечатка во втором абзаце", contact: "reader@example.com");

        var reply = await Admin().ReplyAsync(id, new FeedbackReplyCreateDto("  Спасибо, исправили.\r\nВторая строка  "), adminId);

        reply.Text.Should().Be("Спасибо, исправили.\nВторая строка");
        reply.State.Should().Be(EmailDeliveryState.Pending);
        reply.AuthorName.Should().Be("Админ");
        var entry = await _context.AuditLogEntries.SingleAsync();
        entry.Action.Should().Be(AuditAction.FeedbackReplied);
        entry.ActorId.Should().Be(adminId);
        entry.FromValue.Should().Be(id.ToString());
        entry.ToValue.Should().BeNull();

        var run = await ReplyEmails().SendDueAsync();

        run.Sent.Should().Be(1);
        var email = _sender.Sent.Single();
        email.To.Should().Be("reader@example.com");
        email.Subject.Should().Be("Ответ на ваше обращение — mktba").And.NotContain("reader");
        email.TextBody.Should().Contain("Спасибо, исправили.\nВторая строка").And.Contain("> Опечатка во втором абзаце").And.Contain($"№ {id}");
        var stored = await _context.FeedbackReplies.AsNoTracking().SingleAsync();
        stored.State.Should().Be(EmailDeliveryState.Sent);
        stored.SentAt.Should().Be(Start);
        (await Admin().GetAsync(id)).Replies.Single().State.Should().Be(EmailDeliveryState.Sent);
    }

    [Fact]
    public async Task GivenMailServerAway_WhenReplyIsSent_ThenItStaysPendingWithADelay()
    {
        var id = await AddAsync("Текст", contact: "reader@example.com");
        await Admin().ReplyAsync(id, new FeedbackReplyCreateDto("Ответ"), await AddAdminAsync());
        _sender.Failure = new EmailSendException("SMTP: connection refused", permanent: false);

        var run = await ReplyEmails().SendDueAsync();

        run.ServerUnavailable.Should().BeTrue();
        var stored = await _context.FeedbackReplies.AsNoTracking().SingleAsync();
        stored.State.Should().Be(EmailDeliveryState.Pending);
        stored.Attempts.Should().Be(1);
        stored.NextAttemptAt.Should().BeAfter(Start);
        stored.LastError.Should().Be("SMTP: connection refused");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("@reader_tg")]
    public async Task GivenNoEmailContact_WhenAdminReplies_ThenItIsAConflictAndNothingIsQueued(string? contact)
    {
        var id = await AddAsync("Текст", contact: contact);

        var adminId = await AddAdminAsync();
        var act = () => Admin().ReplyAsync(id, new FeedbackReplyCreateDto("Ответ"), adminId);

        (await act.Should().ThrowAsync<ConflictException>()).Which.Error.Code.Should().Be("feedback_contact_not_email");
        (await _context.FeedbackReplies.AnyAsync()).Should().BeFalse();
        (await _context.AuditLogEntries.AnyAsync()).Should().BeFalse();
    }

    [Theory]
    [InlineData(" \u0000 ", "feedback_reply_text_required")]
    [InlineData(null, "feedback_reply_text_too_long")]
    public async Task GivenInvalidText_WhenAdminReplies_ThenValidationFails(string? text, string code)
    {
        var id = await AddAsync("Текст", contact: "reader@example.com");

        var act = () => Admin().ReplyAsync(id, new FeedbackReplyCreateDto(text ?? new string('а', FeedbackReply.TextMaxLength + 1)), null);

        (await act.Should().ThrowAsync<ValidationException>()).Which.Error.Code.Should().Be(code);
    }

    private async Task<List<int>> ListIds(
        FeedbackType? type = null, FeedbackStatusFilter? status = null, DateOnly? from = null, DateOnly? to = null, string? search = null)
        => (await Admin().ListAsync(type, status, from, to, search, 1, 50)).Items.Select(i => i.Id).ToList();

    private async Task<int> AddAsync(
        string text,
        FeedbackType type = FeedbackType.Idea,
        string? contact = null,
        int? issue = null,
        FeedbackIssueState? issueState = null,
        string? labels = null,
        FeedbackDeliveryState? state = null)
    {
        var message = new FeedbackMessage
        {
            DeliveryKey = Guid.NewGuid(),
            Type = type,
            Text = text,
            Contact = contact,
            CreatedAtUtc = _clock.GetUtcNow().UtcDateTime,
            NextAttemptAtUtc = _clock.GetUtcNow().UtcDateTime,
            DeliveryState = state ?? (issue is null ? FeedbackDeliveryState.Pending : FeedbackDeliveryState.Delivered),
            GitHubIssueNumber = issue,
            GitHubIssueUrl = issue is null ? null : $"https://github.test/issues/{issue}",
            IssueState = issueState,
            IssueLabels = labels,
            IssueCheckedAtUtc = issueState is null ? null : _clock.GetUtcNow().UtcDateTime,
        };
        _context.FeedbackMessages.Add(message);
        await _context.SaveChangesAsync();
        _context.ChangeTracker.Clear();
        return message.Id;
    }

    private async Task<int> AddAdminAsync()
    {
        var user = new User { Email = $"admin-{Guid.NewGuid():N}@example.com", DisplayName = "Админ", Role = UserRole.Admin, PasswordHash = "x" };
        _context.Users.Add(user);
        await _context.SaveChangesAsync();
        _context.ChangeTracker.Clear();
        return user.Id;
    }

    private FeedbackDeliveryService Delivery() => new(
        new FeedbackRepository(_context),
        _tracker,
        Options.Create(new FeedbackOptions()),
        _clock,
        NullLogger<FeedbackDeliveryService>.Instance);

    private FeedbackAdminService Admin() => new(_context, new AuditLogRepository(_context), _clock);

    private FeedbackReplyEmailService ReplyEmails() => new(
        _context,
        _sender,
        Options.Create(new EmailOptions()),
        _clock,
        NullLogger<FeedbackReplyEmailService>.Instance);

    /// <summary>A tracker that only answers state questions; a number missing from <see cref="Statuses"/> is a gone issue.</summary>
    private sealed class StatusTracker : IFeedbackIssueTracker
    {
        public bool IsConfigured { get; set; } = true;

        public Dictionary<int, FeedbackIssueStatus> Statuses { get; } = [];

        public FeedbackTrackerException? Failure { get; set; }

        public List<int> Asked { get; } = [];

        public Task<FeedbackIssueRef?> FindByMarkerAsync(string marker, DateTime sinceUtc, CancellationToken cancellationToken)
            => throw new InvalidOperationException("Not a delivery test.");

        public Task<FeedbackIssueRef> CreateAsync(string title, string body, IReadOnlyList<string> labels, CancellationToken cancellationToken)
            => throw new InvalidOperationException("Not a delivery test.");

        public Task<FeedbackIssueStatus?> GetStatusAsync(int number, CancellationToken cancellationToken)
        {
            Asked.Add(number);
            if (Failure is not null)
            {
                throw Failure;
            }

            return Task.FromResult(Statuses.GetValueOrDefault(number));
        }
    }
}
