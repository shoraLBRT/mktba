namespace Mktba.Application.Configuration;

public sealed class AdminOptions
{
    public const string SectionName = "Admin";

    public AdminAiOptions Ai { get; set; } = new();
}

public sealed class AdminAiOptions
{
    public string MarkdownStylingSystemPrompt { get; set; } = string.Empty;

    public double Temperature { get; set; } = 0.1;

    /// <summary>
    /// E-17 (#147): answer with <c>FakeAiChatClient</c> instead of the configured provider (e2e).
    /// The provider still has to be configured and enabled in the admin, so the settings checks run.
    /// </summary>
    public bool UseFake { get; set; }
}
