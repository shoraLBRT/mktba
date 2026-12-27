namespace Mktba.Domain.Entities;

/// <summary>What an <see cref="AuditLogEntry"/> records (U-09, #135). Stored by name.</summary>
public enum AuditAction
{
    /// <summary>An article's status moved (publication included): <see cref="AuditLogEntry.FromValue"/> → <see cref="AuditLogEntry.ToValue"/>.</summary>
    ArticleStatusChanged = 1,

    /// <summary>An article was moved to the trash.</summary>
    ArticleTrashed = 2,

    /// <summary>An article was taken out of the trash.</summary>
    ArticleRestored = 3,

    /// <summary>A trashed article was deleted for good.</summary>
    ArticlePurged = 4,

    /// <summary>A user was given another role: <see cref="AuditLogEntry.FromValue"/> → <see cref="AuditLogEntry.ToValue"/>.</summary>
    UserRoleChanged = 5,

    /// <summary>
    /// An admin approved a scholar application (V-02, #118); <see cref="AuditLogEntry.TargetUserId"/> is
    /// the applicant. The role change it makes is its own <see cref="UserRoleChanged"/> entry.
    /// </summary>
    ScholarApplicationApproved = 6,

    /// <summary>An admin refused a scholar application (V-02, #118); <see cref="AuditLogEntry.TargetUserId"/> is the applicant.</summary>
    ScholarApplicationRejected = 7,

    /// <summary>
    /// An admin took back a user's scholar status (V-02, #118); the role change is its own
    /// <see cref="UserRoleChanged"/> entry.
    /// </summary>
    ScholarStatusRevoked = 8,

    /// <summary>
    /// A scholar reviewed a revision of an article (V-03, #119): <see cref="AuditLogEntry.ToValue"/> is the
    /// verdict, <see cref="AuditLogEntry.FromValue"/> the verdict it replaced on the same revision (null for a first review).
    /// </summary>
    ArticleReviewed = 9,

    /// <summary>
    /// A scholar made a remark on a block of an article (V-06, #122); the actor is the scholar. Replies are not logged.
    /// </summary>
    ArticleRemarkCreated = 10,

    /// <summary>
    /// The authors or an editor closed a scholar's remark (V-06, #122): <see cref="AuditLogEntry.ToValue"/> is
    /// how (<c>Resolved</c> or <c>Closed</c>).
    /// </summary>
    ArticleRemarkClosed = 11,

    /// <summary>
    /// A closed remark was reopened (V-06, #122): <see cref="AuditLogEntry.FromValue"/> is how it had been
    /// closed.
    /// </summary>
    ArticleRemarkReopened = 12,

    /// <summary>An admin blocked a user (U-10, #136); <see cref="AuditLogEntry.TargetUserId"/> is the user.</summary>
    UserBlocked = 13,

    /// <summary>An admin lifted a user's block (U-10, #136).</summary>
    UserUnblocked = 14,

    /// <summary>
    /// An admin renamed a tag (A-05, #148): <see cref="AuditLogEntry.FromValue"/> → <see cref="AuditLogEntry.ToValue"/>
    /// are the names (cut to the column's length). The directory actions name no article or user.
    /// </summary>
    TagRenamed = 15,

    /// <summary>An admin merged a tag into another (A-05, #148): the merged tag's name → the remaining tag's.</summary>
    TagMerged = 16,

    /// <summary>An admin deleted a tag no article carried (A-05, #148): <see cref="AuditLogEntry.FromValue"/> is its name.</summary>
    TagDeleted = 17,

    /// <summary>An admin deleted a scholar opinion from the directory (A-05, #148): <see cref="AuditLogEntry.FromValue"/> is its name.</summary>
    SchoolDeleted = 18,

    /// <summary>An admin deleted a source from the directory (A-05, #148): <see cref="AuditLogEntry.FromValue"/> is its title.</summary>
    SourceDeleted = 19,

    /// <summary>
    /// An admin changed a site setting (A-08, #149): <see cref="AuditLogEntry.FromValue"/> is the setting's
    /// key (<c>siteName</c>, <c>metrikaCounterId</c>, <c>robotsDisallow</c>…), <see cref="AuditLogEntry.ToValue"/>
    /// its new value cut to the column's length, null when it went back to the default. One entry per
    /// changed setting; the value before is the previous entry of the same key.
    /// </summary>
    SiteSettingChanged = 20,

    /// <summary>
    /// An admin exported content (A-09, #150): <see cref="AuditLogEntry.FromValue"/> is the format (<c>json</c>, <c>markdown</c>),
    /// <see cref="AuditLogEntry.ToValue"/> the number of articles (JSON) or the article's slug (Markdown).
    /// </summary>
    ContentExported = 21,

    /// <summary>An admin imported a content file (A-09, #150): <see cref="AuditLogEntry.FromValue"/> is the conflict mode, <see cref="AuditLogEntry.ToValue"/> the counts as <c>{created}/{failed}</c>.</summary>
    ContentImported = 22,

    /// <summary>
    /// An admin answered a feedback message by email (F-04, #163): <see cref="AuditLogEntry.FromValue"/> is the
    /// message's number. Neither the address nor the text is logged.
    /// </summary>
    FeedbackReplied = 23,

    /// <summary>
    /// A reviewer approved an edit of a Published article (A-04b, #253): <see cref="AuditLogEntry.FromValue"/> →
    /// <see cref="AuditLogEntry.ToValue"/> are the revision numbers readers were and are now served.
    /// </summary>
    ArticleEditApproved = 24,

    /// <summary>
    /// A reviewer returned an edit of a Published article to its author (A-04b, #253): <see cref="AuditLogEntry.ToValue"/>
    /// is the returned revision's number, <see cref="AuditLogEntry.FromValue"/> the one readers stay on.
    /// </summary>
    ArticleEditReturned = 25,

    /// <summary>
    /// An admin deleted every article on the maintenance page, the trash included:
    /// <see cref="AuditLogEntry.FromValue"/> is how many there were.
    /// </summary>
    ContentDeleted = 26,
}

/// <summary>
/// One entry of the audit log (U-09, #135): who did what to which article or user, and when. Written
/// in the same save as the action itself, so an action and its entry are stored together or not at
/// all. Append-only: nothing updates or deletes a row, and nothing removes old rows.
/// The ids are plain columns without foreign keys, so an entry outlives the article (a purge is
/// itself an entry) and the user it names. Nothing else about the request is kept — no IP address,
/// no User-Agent.
/// </summary>
public class AuditLogEntry
{
    public long Id { get; set; }

    /// <summary>When the action happened (UTC).</summary>
    public DateTime OccurredAt { get; set; }

    /// <summary>The signed-in user who did it; null when the action had no user.</summary>
    public int? ActorId { get; set; }

    public AuditAction Action { get; set; }

    /// <summary>The article acted on, for the article actions.</summary>
    public int? ArticleId { get; set; }

    /// <summary>The article's title at the time, so the entry reads the same after a rename or a purge.</summary>
    public string? ArticleTitle { get; set; }

    /// <summary>The user acted on, for <see cref="AuditAction.UserRoleChanged"/>, blocking and the scholar actions.</summary>
    public int? TargetUserId { get; set; }

    /// <summary>The value before the change (a status or a role name); null when the action has none.</summary>
    public string? FromValue { get; set; }

    /// <summary>The value after the change (a status or a role name); null when the action has none.</summary>
    public string? ToValue { get; set; }
}
