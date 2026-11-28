using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Services.Comments;
using Mktba.Application.Services.Notifications;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Application.Tests;

/// <summary>
/// C-05 (#131): a reply tells the author of the comment it answers, a new comment tells everyone who
/// follows the article's comments — once, when readers can first see the comment.
/// </summary>
public sealed class CommentNotificationTests : IDisposable
{
    private static readonly DateTime Now = new(2026, 11, 28, 10, 0, 0, DateTimeKind.Utc);

    private readonly MktbaDbContext _db;
    private readonly FeedbackTests.FakeClock _clock = new(Now);
    private readonly CommentOptions _options = new() { PerUserLimit = 0, PremoderateFirst = 0, DuplicateWindowHours = 0, ReportsToHold = 0 };

    public CommentNotificationTests()
    {
        _db = new MktbaDbContext(new DbContextOptionsBuilder<MktbaDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options);
        _db.Database.EnsureCreated();
    }

    public void Dispose() => _db.Dispose();

    [Fact]
    public async Task GivenACommentAndFollowers_WhenSomeoneReplies_ThenTheAnsweredAuthorGetsTheReplyTheFollowersTheNewCommentAndTheWriterNothing()
    {
        var (articleId, slug) = await ArticleAsync();
        var aisha = await UserAsync("Аиша");
        var umar = await UserAsync("Умар");
        var bilal = await UserAsync("Билал");
        await Comments().SubscribeAsync(articleId, aisha, true, default);
        await Comments().SubscribeAsync(articleId, bilal, true, default);
        await Comments().SubscribeAsync(articleId, umar, true, default);

        var root = await Comments().CreateAsync(articleId, aisha, new("Вопрос  о\nнамазе", null, null), default);
        var reply = await Comments().CreateAsync(articleId, umar, new("Ответ на **вопрос**", root.Id, null), default);
        await Comments().CreateAsync(articleId, aisha, new("Спасибо!", reply.Id, null), default);

        var rows = await _db.Notifications.AsNoTracking().OrderBy(n => n.Id)
            .Select(n => new { n.UserId, n.Type, n.ActorId, n.Excerpt, n.Link, n.ArticleId, n.ArticleTitle, HasEmail = n.Email != null })
            .ToListAsync();
        rows.Select(n => (n.UserId, n.Type, n.ActorId, n.Excerpt)).Should().BeEquivalentTo(
            new[]
            {
                (bilal, NotificationType.ArticleCommented, (int?)aisha, "Вопрос о намазе"),
                (umar, NotificationType.ArticleCommented, (int?)aisha, "Вопрос о намазе"),
                (aisha, NotificationType.CommentReplied, (int?)umar, "Ответ на **вопрос**"),
                (bilal, NotificationType.ArticleCommented, (int?)umar, "Ответ на **вопрос**"),
                (umar, NotificationType.CommentReplied, (int?)aisha, "Спасибо!"),
                (bilal, NotificationType.ArticleCommented, (int?)aisha, "Спасибо!"),
            });
        rows.Should().OnlyContain(n => n.Link == $"/{slug}#comments" && n.ArticleId == articleId && n.ArticleTitle == "Намаз путника" && n.HasEmail);
        (await _db.ArticleComments.AsNoTracking().Select(c => c.PublishedAt).ToListAsync()).Should().OnlyContain(at => at == Now);
    }

    [Fact]
    public async Task GivenAReplyToOnesOwnCommentOnAnEnglishArticle_WhenPublished_ThenNobodyIsToldOfTheirOwnAndTheLinkHasTheLanguage()
    {
        var (articleId, slug) = await ArticleAsync(locale: "en");
        var aisha = await UserAsync("Аиша");
        var bilal = await UserAsync("Билал");
        await Comments().SubscribeAsync(articleId, bilal, true, default);

        var root = await Comments().CreateAsync(articleId, aisha, new("Первое", null, null), default);
        await Comments().CreateAsync(articleId, aisha, new("Дополню", root.Id, null), default);

        var rows = await _db.Notifications.AsNoTracking().Select(n => new { n.UserId, n.Type, n.Link }).ToListAsync();
        rows.Should().HaveCount(2).And.OnlyContain(n => n.UserId == bilal && n.Type == NotificationType.ArticleCommented && n.Link == $"/en/{slug}#comments");
    }

    [Fact]
    public async Task GivenAFollowerWhoSwitchedCommentEmailsOff_WhenACommentIsPublished_ThenTheyGetItInTheListOnly()
    {
        var (articleId, _) = await ArticleAsync();
        var aisha = await UserAsync("Аиша");
        var bilal = await UserAsync("Билал");
        await Comments().SubscribeAsync(articleId, bilal, true, default);
        await NotificationTests.Service(_db, _clock).UpdateSettingsAsync(bilal, new NotificationSettingsWriteDto(true, true, true, false), default);

        await Comments().CreateAsync(articleId, aisha, new("Текст", null, null), default);

        var row = await _db.Notifications.AsNoTracking().Select(n => new { n.UserId, HasEmail = n.Email != null }).SingleAsync();
        (row.UserId, row.HasEmail).Should().Be((bilal, false));
    }

    [Fact]
    public async Task GivenAHeldReply_WhenAModeratorApprovesItAndLaterApprovesItAgainAfterAHold_ThenTheNotificationsGoOutOnceAtTheFirstApproval()
    {
        var (articleId, _) = await ArticleAsync();
        var aisha = await UserAsync("Аиша");
        var newcomer = await UserAsync("Новичок");
        var admin = await UserAsync("Админ", UserRole.Admin);
        var root = await Comments().CreateAsync(articleId, aisha, new("Вопрос", null, null), default);
        _options.PremoderateFirst = 1;

        var held = await Comments().CreateAsync(articleId, newcomer, new("Ответ", root.Id, null), default);
        held.IsPending.Should().BeTrue();
        (await _db.Notifications.CountAsync()).Should().Be(0);
        (await _db.ArticleComments.AsNoTracking().SingleAsync(c => c.Id == held.Id)).PublishedAt.Should().BeNull();

        _clock.Advance(TimeSpan.FromMinutes(5));
        await Moderation().ModerateAsync(held.Id, admin, new(CommentModerationAction.Approve), default);
        var told = await _db.Notifications.AsNoTracking().SingleAsync();
        (told.UserId, told.Type, told.ActorId, told.CreatedAt).Should().Be((aisha, NotificationType.CommentReplied, (int?)newcomer, Now.AddMinutes(5)));

        await Moderation().ModerateAsync(held.Id, admin, new(CommentModerationAction.Hide), default);
        await Moderation().ModerateAsync(held.Id, admin, new(CommentModerationAction.Approve), default);
        (await _db.Notifications.CountAsync()).Should().Be(1);
        (await _db.ArticleComments.AsNoTracking().SingleAsync(c => c.Id == held.Id)).PublishedAt.Should().Be(Now.AddMinutes(5));
    }

    [Fact]
    public async Task GivenAHeldCommentOnAnArticleTakenFromReaders_WhenApproved_ThenNobodyIsToldOfIt()
    {
        var (articleId, _) = await ArticleAsync();
        var bilal = await UserAsync("Билал");
        var newcomer = await UserAsync("Новичок");
        var admin = await UserAsync("Админ", UserRole.Admin);
        await Comments().SubscribeAsync(articleId, bilal, true, default);
        _options.PremoderateFirst = 1;
        var held = await Comments().CreateAsync(articleId, newcomer, new("Текст", null, null), default);
        var article = await _db.Articles.SingleAsync(a => a.Id == articleId);
        article.Status = ArticleStatus.Draft;
        await _db.SaveChangesAsync();

        await Moderation().ModerateAsync(held.Id, admin, new(CommentModerationAction.Approve), default);

        (await _db.Notifications.CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task GivenReaders_WhenTheyFollowAndStopFollowing_ThenTheViewerSaysSoAndOnlyAConfirmedReaderOfAServedArticleMayFollow()
    {
        var (articleId, _) = await ArticleAsync();
        var (draftId, _) = await ArticleAsync(ArticleStatus.Draft);
        var bilal = await UserAsync("Билал");
        var unconfirmed = await UserAsync("Новичок", confirmed: false);

        await Comments().SubscribeAsync(articleId, bilal, true, default);
        await Comments().SubscribeAsync(articleId, bilal, true, default);
        (await Comments().ListAsync(articleId, bilal, 1, 20, default)).Viewer.IsSubscribed.Should().BeTrue();
        (await Comments().ListAsync(articleId, null, 1, 20, default)).Viewer.IsSubscribed.Should().BeFalse();
        (await _db.ArticleCommentSubscriptions.CountAsync()).Should().Be(1);

        var notConfirmed = () => Comments().SubscribeAsync(articleId, unconfirmed, true, default);
        var draft = () => Comments().SubscribeAsync(draftId, bilal, true, default);
        (await notConfirmed.Should().ThrowAsync<ConflictException>()).Which.Error.Code.Should().Be("email_not_confirmed");
        (await draft.Should().ThrowAsync<NotFoundException>()).Which.Error.Code.Should().Be("article_not_found");

        await Comments().SubscribeAsync(articleId, bilal, false, default);
        await Comments().SubscribeAsync(articleId, bilal, false, default);
        await Comments().SubscribeAsync(draftId, bilal, false, default);
        (await Comments().ListAsync(articleId, bilal, 1, 20, default)).Viewer.IsSubscribed.Should().BeFalse();
        (await _db.ArticleCommentSubscriptions.CountAsync()).Should().Be(0);
    }

    [Fact]
    public void GivenACommentNotification_WhenItsEmailIsWorded_ThenItNamesTheArticleAndTheLinkButNeverTheCommentsText()
    {
        var options = new EmailOptions { SiteUrl = "https://mktba.test" };
        var notification = new Notification
        {
            Type = NotificationType.CommentReplied,
            ArticleTitle = "Намаз путника",
            Excerpt = "Секретный ответ",
            Link = "/namaz#comments",
        };

        NotificationEmailFormatter.Subject(notification, options).Should().Be("Ответ на ваш комментарий — mktba");
        NotificationEmailFormatter.Body(notification, "Аиша", options).Should()
            .Contain("На ваш комментарий к статье «Намаз путника» ответили.")
            .And.Contain("https://mktba.test/namaz#comments")
            .And.NotContain("Секретный");
        notification.Type = NotificationType.ArticleCommented;
        NotificationEmailFormatter.Subject(notification, options).Should().Be("Новый комментарий к статье — mktba");
    }

    private ArticleCommentService Comments() =>
        new(_db, _clock, Options.Create(_options), NullLogger<ArticleCommentService>.Instance, NotificationTests.Service(_db, _clock));

    private CommentModerationService Moderation() => new(_db, _clock, NotificationTests.Service(_db, _clock));

    private async Task<int> UserAsync(string name, UserRole role = UserRole.Reader, bool confirmed = true)
    {
        var user = new User
        {
            Email = $"{Guid.NewGuid():N}@mktba.test",
            Role = role,
            DisplayName = name,
            EmailConfirmedAtUtc = confirmed ? Now : null,
        };
        _db.Users.Add(user);
        await _db.SaveChangesAsync();
        return user.Id;
    }

    private async Task<(int Id, string Slug)> ArticleAsync(ArticleStatus status = ArticleStatus.Published, string locale = "ru")
    {
        var article = new Article
        {
            Title = "Намаз путника",
            Slug = $"a-{Guid.NewGuid():N}",
            Locale = locale,
            Status = status,
            CreatedAt = Now,
            UpdatedAt = Now,
        };
        _db.Articles.Add(article);
        await _db.SaveChangesAsync();
        return (article.Id, article.Slug);
    }
}
