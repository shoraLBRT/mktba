namespace Mktba.Application.Configuration;

/// <summary>
/// The <c>Trash</c> configuration section (M-11 follow-up, #355): how long a trashed article is kept
/// before the purge worker deletes it for good, and how often the worker looks.
/// </summary>
public sealed class TrashOptions
{
    public const string SectionName = "Trash";

    /// <summary>Days an article stays in the trash before it is purged (owner decision in #198: 7).</summary>
    public int RetentionDays { get; set; } = 7;

    /// <summary>How often the purge runs, in hours.</summary>
    public int PurgeIntervalHours { get; set; } = 1;

    public TimeSpan Retention => TimeSpan.FromDays(Math.Max(1, RetentionDays));

    public TimeSpan PurgeInterval => TimeSpan.FromHours(Math.Max(1, PurgeIntervalHours));
}
