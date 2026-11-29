using System.Diagnostics.CodeAnalysis;
using Mktba.Application.Exceptions;

namespace Mktba.Application.Services.Ai;

/// <summary>One request to the AI provider: the admin's settings plus the prompt and the text.</summary>
public sealed record AiChatRequest(
    string BaseUrl,
    string ApiKey,
    string Model,
    double Temperature,
    string SystemPrompt,
    string UserText);

/// <summary>The provider's whole answer, or why there is none.</summary>
public sealed record AiChatCompletion(
    [property: MemberNotNullWhen(true, "Text")]
    [property: MemberNotNullWhen(false, "Error")]
    bool IsSuccess,
    string? Text,
    AppError? Error)
{
    public static AiChatCompletion Success(string text) => new(true, text, null);
    public static AiChatCompletion Failure(AppError error) => new(false, null, error);
}

/// <summary>
/// An answer that has started to arrive: its pieces in order, or why it did not start. A failure
/// after the start surfaces as an exception from the enumeration.
/// </summary>
public sealed record AiChatStream(
    [property: MemberNotNullWhen(true, "Chunks")]
    [property: MemberNotNullWhen(false, "Error")]
    bool IsSuccess,
    IAsyncEnumerable<string>? Chunks,
    AppError? Error)
{
    public static AiChatStream Started(IAsyncEnumerable<string> chunks) => new(true, chunks, null);
    public static AiChatStream Failure(AppError error) => new(false, null, error);
}

/// <summary>
/// The only way out to an AI provider (E-17, #147). The real client speaks the OpenAI-compatible
/// chat-completions API; tests and e2e (<c>Admin:Ai:UseFake</c>) use <see cref="FakeAiChatClient"/>.
/// </summary>
public interface IAiChatClient
{
    Task<AiChatCompletion> CompleteAsync(AiChatRequest request, CancellationToken cancellationToken);

    /// <summary>Opens a streamed answer; the provider's errors before the first piece are a failure, not an exception.</summary>
    Task<AiChatStream> OpenStreamAsync(AiChatRequest request, CancellationToken cancellationToken);
}
