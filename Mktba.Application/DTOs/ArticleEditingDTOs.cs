namespace Mktba.Application.DTOs
{
    /// <summary>Another user who has the article open in the editor (E-16, #146).</summary>
    /// <param name="DisplayName">Their display name; null when they have not set one.</param>
    /// <param name="LastSeenAt">When their editor last reported itself (UTC).</param>
    public record ArticleEditorPresenceDto(int UserId, string? DisplayName, DateTime LastSeenAt);

    /// <summary>The answer to an editor's report that it has the article open.</summary>
    /// <param name="OtherEditors">Everyone else with the article open now, longest first; empty when nobody.</param>
    /// <param name="HeartbeatSeconds">How often the editor should report again.</param>
    public record ArticleEditingDto(List<ArticleEditorPresenceDto> OtherEditors, int HeartbeatSeconds);
}
