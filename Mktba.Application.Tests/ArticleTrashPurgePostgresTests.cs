using AutoMapper;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Mktba.Application.Mappings;
using Mktba.Application.Services;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Tests;

/// <summary>
/// #355 on a real PostgreSQL: the trash purge deletes a trashed subtree for good, children first (the
/// parent FK is Restrict), and the database cascades or sets null everything that hangs on it.
/// </summary>
public class ArticleTrashPurgePostgresTests : IClassFixture<PostgresDatabaseFixture>
{
    private static readonly DateTime Start = new(2026, 11, 1, 12, 0, 0, DateTimeKind.Utc);

    private readonly PostgresDatabaseFixture _database;

    public ArticleTrashPurgePostgresTests(PostgresDatabaseFixture database)
    {
        _database = database;
    }

    [Fact]
    public async Task GivenTrashedSubtreeWithEverythingThatHangsOnIt_WhenExpired_ThenPurgedWithCascadesAndSetNulls()
    {
        var key = Guid.NewGuid().ToString("N")[..12];
        var clock = new FeedbackTests.FakeClock(Start);
        int sectionId, childId, translationId, scholarId, feedbackId, notificationId;
        await using (var context = _database.CreateContext())
        {
            var scholar = new User { Email = $"scholar-{key}@mktba.test", PasswordHash = "hash", Role = UserRole.Scholar };
            context.Users.Add(scholar);
            var opinion = new Opinion { Content = "Текст", IsDefault = true };
            var paragraph = new Paragraph { Order = 1, Opinions = [opinion] };
            var section = new Article
            {
                Title = "Раздел", Slug = $"razdel-{key}", Status = ArticleStatus.Published, PublishedAt = Start,
                Paragraphs = [paragraph],
                SlugRedirects = [new ArticleSlugRedirect { Slug = $"staryi-{key}" }],
                OutgoingLinks = [new ArticleLink { TargetSlug = $"drugaya-{key}" }],
            };
            var child = new Article { Title = "Подстатья", Slug = $"podstatya-{key}", Status = ArticleStatus.Draft, ParentArticle = section };
            context.Articles.AddRange(section, child);
            await context.SaveChangesAsync();
            sectionId = section.Id;
            childId = child.Id;
            scholarId = scholar.Id;

            var revision = new ArticleRevision { ArticleId = section.Id, Number = 1, CreatedAt = Start, Snapshot = "{}" };
            context.ArticleRevisions.Add(revision);
            await context.SaveChangesAsync();
            section.PublishedRevisionId = revision.Id;
            var translation = new Article
            {
                Title = "Section", Slug = $"section-{key}", Locale = "en", TranslationGroupId = section.TranslationGroupId,
                TranslatedFromId = section.Id, TranslatedFromRevision = 1,
            };
            context.Articles.Add(translation);
            var remark = new ArticleRemark
            {
                ArticleId = section.Id, RevisionId = revision.Id, ScholarId = scholar.Id, ParagraphId = paragraph.Id,
                Excerpt = "Текст", CreatedAt = Start, UpdatedAt = Start,
            };
            context.Set<ArticleRemark>().Add(remark);
            context.Set<ArticleReview>().Add(new ArticleReview
            {
                ArticleId = section.Id, RevisionId = revision.Id, ScholarId = scholar.Id, Verdict = ArticleReviewVerdict.Confirmed,
                CreatedAt = Start, UpdatedAt = Start,
            });
            context.Set<ArticleComment>().Add(new ArticleComment { ArticleId = section.Id, AuthorId = scholar.Id, Body = "Комментарий", CreatedAt = Start });
            context.Set<ArticleDraft>().Add(new ArticleDraft { ArticleId = section.Id, UserId = scholar.Id, Snapshot = "{}", UpdatedAt = Start });
            var feedback = new FeedbackMessage
            {
                DeliveryKey = Guid.NewGuid(), Type = FeedbackType.ArticleError, Text = "Ошибка", ArticleId = section.Id, ParagraphId = paragraph.Id, OpinionId = opinion.Id,
                CreatedAtUtc = Start, NextAttemptAtUtc = Start,
            };
            context.FeedbackMessages.Add(feedback);
            await context.SaveChangesAsync();
            var notification = new Notification
            {
                UserId = scholar.Id, Type = NotificationType.ScholarApplicationApproved, ArticleId = section.Id, RemarkId = remark.Id,
                ArticleTitle = "Раздел", Link = "/admin", CreatedAt = Start,
            };
            context.Set<Notification>().Add(notification);
            await context.SaveChangesAsync();
            translationId = translation.Id;
            feedbackId = feedback.Id;
            notificationId = notification.Id;

            await Service(context, clock).MoveSubtreeToTrashAsync(section.Id, deletedById: scholar.Id);
        }

        clock.Advance(TimeSpan.FromDays(7).Add(TimeSpan.FromMinutes(1)));
        await using (var context = _database.CreateContext())
        {
            var run = await Service(context, clock).PurgeExpiredAsync(TimeSpan.FromDays(7));
            run.FirstError.Should().BeNull();
            run.Purged.Should().BeGreaterThanOrEqualTo(2);
        }

        await using (var context = _database.CreateContext())
        {
            int[] purged = [sectionId, childId];
            (await context.Articles.IgnoreQueryFilters().CountAsync(article => purged.Contains(article.Id))).Should().Be(0);
            (await context.Paragraphs.CountAsync(paragraph => paragraph.ArticleId == sectionId)).Should().Be(0);
            (await context.ArticleRevisions.CountAsync(revision => revision.ArticleId == sectionId)).Should().Be(0);
            (await context.Set<ArticleLink>().CountAsync(link => link.ArticleId == sectionId)).Should().Be(0);
            (await context.Set<ArticleSlugRedirect>().CountAsync(redirect => redirect.ArticleId == sectionId)).Should().Be(0);
            (await context.Set<ArticleReview>().CountAsync(review => review.ArticleId == sectionId)).Should().Be(0);
            (await context.Set<ArticleRemark>().CountAsync(remark => remark.ArticleId == sectionId)).Should().Be(0);
            (await context.Set<ArticleComment>().CountAsync(comment => comment.ArticleId == sectionId)).Should().Be(0);
            (await context.Set<ArticleDraft>().CountAsync(draft => draft.ArticleId == sectionId)).Should().Be(0);

            var feedback = await context.FeedbackMessages.SingleAsync(message => message.Id == feedbackId);
            feedback.ArticleId.Should().BeNull();
            feedback.ParagraphId.Should().BeNull();
            feedback.OpinionId.Should().BeNull();
            var notification = await context.Set<Notification>().SingleAsync(entry => entry.Id == notificationId);
            notification.ArticleId.Should().BeNull();
            notification.RemarkId.Should().BeNull();
            var translation = await context.Articles.SingleAsync(article => article.Id == translationId);
            translation.TranslatedFromId.Should().BeNull();
            (await context.Users.AnyAsync(user => user.Id == scholarId)).Should().BeTrue();

            (await context.DeletedArticleSlugs.Where(deleted => deleted.Slug.EndsWith(key)).Select(deleted => deleted.Slug).ToListAsync())
                .Should().BeEquivalentTo([$"razdel-{key}", $"staryi-{key}"]);
            var purges = await context.AuditLogEntries
                .Where(entry => entry.Action == AuditAction.ArticlePurged && purged.Contains(entry.ArticleId!.Value))
                .OrderBy(entry => entry.Id)
                .ToListAsync();
            purges.Select(entry => entry.ArticleId).Should().Equal(childId, sectionId);
            purges.Should().OnlyContain(entry => entry.ActorId == null);
        }
    }

    private static ArticleService Service(MktbaDbContext context, TimeProvider clock) => new(
        new ArticleRepository(context),
        new MapperConfiguration(cfg => cfg.AddProfile<MappingProfile>(), NullLoggerFactory.Instance).CreateMapper(),
        clock,
        new RecordingSearchEngineNotifier(),
        new AuditLogRepository(context));
}
