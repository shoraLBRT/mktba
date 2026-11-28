using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Services;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Tests;

/// <summary>U-10 (#136): blocking ends a user's sessions and is logged; the last working admin stays; an unused invite can get a new code.</summary>
public sealed class UserBlockingTests : IDisposable
{
    private static readonly DateTime Start = new(2026, 11, 28, 12, 0, 0, DateTimeKind.Utc);

    private readonly Infrastructure.Data.MktbaDbContext _context;
    private readonly FeedbackTests.FakeClock _clock = new(Start);
    private readonly UserAdminService _users;
    private readonly User _admin;

    public UserBlockingTests()
    {
        _context = TestDbHelper.CreateInMemoryContext();
        _users = new UserAdminService(new UserRepository(_context), new AuditLogRepository(_context), _clock);
        _admin = AddUser("admin@mktba.test", UserRole.Admin);
    }

    public void Dispose() => _context.Dispose();

    [Fact]
    public async Task GivenAnAuthorWithTwoSessions_WhenBlocked_ThenBothSessionsEndAndTheBlockIsLogged()
    {
        var author = AddUser("author@mktba.test", UserRole.Author);
        AddSession(author.Id);
        AddSession(author.Id);
        var adminSession = AddSession(_admin.Id);

        var result = await _users.BlockAsync(author.Id, _admin.Id);

        result.BlockedAtUtc.Should().Be(Start);
        (await _context.RefreshSessions.Where(s => s.UserId == author.Id).ToListAsync())
            .Should().OnlyContain(s => s.RevokedAtUtc == Start);
        (await _context.RefreshSessions.SingleAsync(s => s.Id == adminSession.Id)).RevokedAtUtc.Should().BeNull();
        var entry = await _context.AuditLogEntries.SingleAsync();
        entry.Action.Should().Be(AuditAction.UserBlocked);
        entry.ActorId.Should().Be(_admin.Id);
        entry.TargetUserId.Should().Be(author.Id);
    }

    [Fact]
    public async Task GivenABlockedUser_WhenBlockedAgainOrUnblocked_ThenOnlyTheUnblockIsLogged()
    {
        var author = AddUser("author@mktba.test", UserRole.Author);
        await _users.BlockAsync(author.Id, _admin.Id);

        (await _users.BlockAsync(author.Id, _admin.Id)).BlockedAtUtc.Should().Be(Start);
        (await _users.UnblockAsync(author.Id, _admin.Id)).BlockedAtUtc.Should().BeNull();
        (await _users.UnblockAsync(author.Id, _admin.Id)).BlockedAtUtc.Should().BeNull();

        (await _context.AuditLogEntries.OrderBy(e => e.Id).Select(e => e.Action).ToListAsync())
            .Should().Equal(AuditAction.UserBlocked, AuditAction.UserUnblocked);
    }

    [Fact]
    public async Task GivenAnAdmin_WhenBlockingThemselves_ThenItIsRefused()
    {
        AddUser("other-admin@mktba.test", UserRole.Admin);

        var act = () => _users.BlockAsync(_admin.Id, _admin.Id);

        (await act.Should().ThrowAsync<ValidationException>()).Which.Error.Code.Should().Be("user_block_self");
        (await _context.Users.SingleAsync(u => u.Id == _admin.Id)).BlockedAtUtc.Should().BeNull();
    }

    [Fact]
    public async Task GivenTheOnlyWorkingAdmin_WhenBlockedWithoutAnActor_ThenItIsRefused()
    {
        var act = () => _users.BlockAsync(_admin.Id, blockedById: null);

        (await act.Should().ThrowAsync<ValidationException>()).Which.Error.Code.Should().Be("last_admin_block");
    }

    [Fact]
    public async Task GivenTwoAdminsAndOneIsBlocked_WhenTheOtherDemotesThemselves_ThenItIsRefusedAsTheLastWorkingAdmin()
    {
        var other = AddUser("other-admin@mktba.test", UserRole.Admin);
        await _users.BlockAsync(other.Id, _admin.Id);

        var act = () => _users.ChangeRoleAsync(_admin.Id, UserRole.Author, _admin.Id);

        (await act.Should().ThrowAsync<ValidationException>()).Which.Error.Code.Should().Be("last_admin_demotion");
        // The blocked admin can still be demoted: they are not the one keeping the platform running.
        (await _users.ChangeRoleAsync(other.Id, UserRole.Reader, _admin.Id)).Role.Should().Be(UserRole.Reader);
    }

    [Fact]
    public async Task GivenAnUnknownUser_WhenBlocking_ThenItIsNotFound()
    {
        var act = () => _users.BlockAsync(987654, _admin.Id);

        (await act.Should().ThrowAsync<NotFoundException>()).Which.Error.Code.Should().Be("user_not_found");
    }

    [Fact]
    public async Task GivenAnExpiredInvite_WhenReissued_ThenOnlyTheNewCodeIsStoredAndItRunsFromNow()
    {
        var invites = new InviteService(new InviteRepository(_context), _clock, Options.Create(new AuthOptions { InviteTokenLifetimeHours = 24 }));
        var first = await invites.CreateAsync(_admin.Id, new InviteCreateRequestDto { Role = UserRole.Author, Note = "Для Ахмада" });
        _clock.Advance(TimeSpan.FromHours(30));

        var second = await invites.ReissueAsync(first.Id, new InviteReissueRequestDto { LifetimeHours = 72 });

        second.Id.Should().Be(first.Id);
        second.Token.Should().NotBe(first.Token);
        var stored = await _context.Invites.SingleAsync();
        stored.TokenHash.Should().Be(SessionService.HashToken(second.Token));
        stored.ExpiresAtUtc.Should().Be(Start.AddHours(30 + 72));
        stored.Role.Should().Be(UserRole.Author);
        stored.Note.Should().Be("Для Ахмада");
        stored.StatusAt(_clock.GetUtcNow().UtcDateTime).Should().Be(InviteStatus.Active);
    }

    [Fact]
    public async Task GivenARevokedInvite_WhenReissued_ThenItIsRefused()
    {
        var invites = new InviteService(new InviteRepository(_context), _clock, Options.Create(new AuthOptions { InviteTokenLifetimeHours = 24 }));
        var created = await invites.CreateAsync(_admin.Id, new InviteCreateRequestDto { Role = UserRole.Reader });
        await invites.RevokeAsync(created.Id);

        var act = () => invites.ReissueAsync(created.Id, new InviteReissueRequestDto());

        (await act.Should().ThrowAsync<ValidationException>()).Which.Error.Code.Should().Be("invite_revoked");
    }

    private User AddUser(string email, UserRole role)
    {
        var user = new User { Email = email, Role = role, PasswordHash = "x" };
        _context.Users.Add(user);
        _context.SaveChanges();
        return user;
    }

    private RefreshSession AddSession(int userId)
    {
        var session = new RefreshSession
        {
            FamilyId = Guid.NewGuid(),
            UserId = userId,
            TokenHash = Guid.NewGuid().ToString("N"),
            CreatedAtUtc = Start,
            ExpiresAtUtc = Start.AddDays(30),
        };
        _context.RefreshSessions.Add(session);
        _context.SaveChanges();
        return session;
    }
}
