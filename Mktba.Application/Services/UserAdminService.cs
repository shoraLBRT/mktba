using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services;

/// <summary>
/// Admin management of existing users: the list (U-10, #136), changing a user's role (U-04, #32),
/// blocking and unblocking (U-10, #136). The platform never loses its last working administrator:
/// the last admin who is not blocked can neither be given another role nor be blocked.
/// </summary>
public class UserAdminService
{
    private readonly UserRepository _users;
    private readonly AuditLogRepository _auditLog;
    private readonly TimeProvider _clock;

    public UserAdminService(UserRepository users, AuditLogRepository auditLog, TimeProvider clock)
    {
        _users = users;
        _auditLog = auditLog;
        _clock = clock;
    }

    /// <summary>
    /// Gives user <paramref name="userId"/> <paramref name="role"/>. The change applies from their next
    /// request, since the role is read from the database every time. The last admin who is not blocked
    /// cannot be given another role, so the platform never loses its last administrator. A real change
    /// is an entry of the audit log (U-09, #135) in the same save; giving a user the role they already
    /// have is not.
    /// </summary>
    /// <param name="changedById">The admin making the change, recorded in the audit log.</param>
    public async Task<UserSummaryDto> ChangeRoleAsync(
        int userId, UserRole role, int? changedById = null, CancellationToken cancellationToken = default)
    {
        if (!Enum.IsDefined(role))
        {
            throw new ValidationException(AppErrors.RoleInvalid);
        }

        var user = await _users.GetByIdAsync(userId)
            ?? throw new NotFoundException(AppErrors.UserNotFound(userId));

        if (role != UserRole.Admin && await IsLastWorkingAdminAsync(user, cancellationToken))
        {
            throw new ValidationException(AppErrors.LastAdminDemotion);
        }

        if (user.Role != role)
        {
            AddEntry(AuditAction.UserRoleChanged, user.Id, changedById, user.Role.ToString(), role.ToString());
        }

        user.Role = role;
        await _users.SaveChangesAsync();
        return UserSummaryDto.From(user);
    }

    /// <summary>
    /// Blocks user <paramref name="userId"/>: they can no longer sign in, and every session they had ends
    /// in the same save, so the access tokens already issued stop working on their next request. An admin
    /// cannot block themselves, and the last admin who is not blocked cannot be blocked. Blocking a blocked
    /// user changes nothing and logs nothing.
    /// </summary>
    /// <param name="blockedById">The admin blocking, recorded in the audit log.</param>
    public async Task<UserSummaryDto> BlockAsync(int userId, int? blockedById, CancellationToken cancellationToken = default)
    {
        var user = await _users.GetByIdAsync(userId)
            ?? throw new NotFoundException(AppErrors.UserNotFound(userId));

        if (user.Id == blockedById)
        {
            throw new ValidationException(AppErrors.UserBlockSelf);
        }

        if (user.BlockedAtUtc.HasValue)
        {
            return UserSummaryDto.From(user);
        }

        if (await IsLastWorkingAdminAsync(user, cancellationToken))
        {
            throw new ValidationException(AppErrors.LastAdminBlock);
        }

        var nowUtc = _clock.GetUtcNow().UtcDateTime;
        user.BlockedAtUtc = nowUtc;
        foreach (var session in await _users.ListUnrevokedSessionsAsync(user.Id, cancellationToken))
        {
            session.RevokedAtUtc = nowUtc;
        }

        AddEntry(AuditAction.UserBlocked, user.Id, blockedById);
        await _users.SaveChangesAsync();
        return UserSummaryDto.From(user);
    }

    /// <summary>
    /// Lifts the block of user <paramref name="userId"/>: they may sign in again (their old sessions stay
    /// ended). Unblocking a user who is not blocked changes nothing and logs nothing.
    /// </summary>
    /// <param name="unblockedById">The admin unblocking, recorded in the audit log.</param>
    public async Task<UserSummaryDto> UnblockAsync(int userId, int? unblockedById, CancellationToken cancellationToken = default)
    {
        var user = await _users.GetByIdAsync(userId)
            ?? throw new NotFoundException(AppErrors.UserNotFound(userId));

        if (user.BlockedAtUtc is null)
        {
            return UserSummaryDto.From(user);
        }

        user.BlockedAtUtc = null;
        AddEntry(AuditAction.UserUnblocked, user.Id, unblockedById);
        await _users.SaveChangesAsync();
        return UserSummaryDto.From(user);
    }

    /// <summary>Whether <paramref name="user"/> is an admin who is not blocked and the only such admin.</summary>
    private async Task<bool> IsLastWorkingAdminAsync(User user, CancellationToken cancellationToken)
        => user.Role == UserRole.Admin
            && user.BlockedAtUtc is null
            && await _users.CountUnblockedByRoleAsync(UserRole.Admin, cancellationToken) <= 1;

    private void AddEntry(AuditAction action, int targetUserId, int? actorId, string? fromValue = null, string? toValue = null)
        => _auditLog.Add(new AuditLogEntry
        {
            OccurredAt = _clock.GetUtcNow().UtcDateTime,
            ActorId = actorId,
            Action = action,
            TargetUserId = targetUserId,
            FromValue = fromValue,
            ToValue = toValue,
        });
}
