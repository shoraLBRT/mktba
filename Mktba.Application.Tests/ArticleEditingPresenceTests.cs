using FluentAssertions;
using Mktba.Application.Services;

namespace Mktba.Application.Tests;

/// <summary>E-16 (#146): who has an article open in the editor, with expiry computed when read.</summary>
public class ArticleEditingPresenceTests
{
    private readonly FakeClock _clock = new(new DateTime(2026, 11, 29, 10, 0, 0, DateTimeKind.Utc));
    private readonly ArticleEditingPresence _presence;

    public ArticleEditingPresenceTests()
    {
        _presence = new ArticleEditingPresence(_clock);
    }

    [Fact]
    public void Others_lists_everyone_but_the_caller_oldest_first()
    {
        _presence.Report(1, userId: 10);
        _clock.Advance(TimeSpan.FromSeconds(5));
        _presence.Report(1, userId: 20);
        _presence.Report(2, userId: 30);

        _presence.Others(1, userId: 20).Select(o => o.UserId).Should().Equal(10);
        _presence.Others(1, userId: 99).Select(o => o.UserId).Should().Equal(10, 20);
        _presence.Others(3, userId: 10).Should().BeEmpty();
    }

    [Fact]
    public void A_report_older_than_the_ttl_counts_as_gone()
    {
        _presence.Report(1, userId: 10);

        _clock.Advance(ArticleEditingPresence.Ttl - TimeSpan.FromSeconds(1));
        _presence.Others(1, userId: 20).Should().ContainSingle();

        _clock.Advance(TimeSpan.FromSeconds(1));
        _presence.Others(1, userId: 20).Should().BeEmpty();
    }

    [Fact]
    public void A_new_report_keeps_the_editor_live()
    {
        _presence.Report(1, userId: 10);
        _clock.Advance(ArticleEditingPresence.HeartbeatInterval);
        _presence.Report(1, userId: 10);
        _clock.Advance(ArticleEditingPresence.Ttl - TimeSpan.FromSeconds(1));

        _presence.Others(1, userId: 20).Should().ContainSingle().Which.LastSeenAt.Should().Be(
            new DateTimeOffset(2026, 11, 29, 10, 0, 30, TimeSpan.Zero));
    }

    [Fact]
    public void Leaving_removes_the_report()
    {
        _presence.Report(1, userId: 10);
        _presence.Leave(1, userId: 10);
        _presence.Leave(1, userId: 10);
        _presence.Leave(5, userId: 10);

        _presence.Others(1, userId: 20).Should().BeEmpty();
        _presence.ArticleCount.Should().Be(0);
    }

    [Fact]
    public void Many_articles_with_stale_reports_are_swept()
    {
        for (var articleId = 1; articleId <= ArticleEditingPresence.SweepThreshold; articleId++)
        {
            _presence.Report(articleId, userId: 10);
        }

        _clock.Advance(ArticleEditingPresence.Ttl);
        _presence.Report(ArticleEditingPresence.SweepThreshold + 1, userId: 10);

        _presence.ArticleCount.Should().Be(1);
    }

    private sealed class FakeClock(DateTime start) : TimeProvider
    {
        private DateTimeOffset _now = new(start);

        public override DateTimeOffset GetUtcNow() => _now;

        public void Advance(TimeSpan by) => _now = _now.Add(by);
    }
}
