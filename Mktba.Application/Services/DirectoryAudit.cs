using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Application.Services;

/// <summary>
/// The audit-log entries of the admin's directory actions (A-05, #148): a tag renamed, merged or
/// deleted, a scholar opinion or a source deleted. They name no article or user, so the names go into
/// <see cref="AuditLogEntry.FromValue"/> / <see cref="AuditLogEntry.ToValue"/>, cut to the column's
/// length with an ellipsis.
/// </summary>
internal static class DirectoryAudit
{
    private const int MaxLength = MktbaDbContext.AuditValueMaxLength;

    public static AuditLogEntry Entry(AuditAction action, int? actorId, DateTime occurredAt, string from, string? to = null)
        => new()
        {
            OccurredAt = occurredAt,
            ActorId = actorId,
            Action = action,
            FromValue = Cut(from),
            ToValue = to is null ? null : Cut(to),
        };

    /// <summary>The value as stored: whole when it fits, else its start and «…».</summary>
    public static string Cut(string value)
        => value.Length <= MaxLength ? value : string.Concat(value.AsSpan(0, MaxLength - 1), "…");
}
