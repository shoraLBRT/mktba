using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;

namespace Mktba.Application.Services.Ai;

/// <summary>
/// A deterministic stand-in for the AI provider (tests, e2e with <c>Admin:Ai:UseFake</c>): it
/// "styles" a text by making its first word bold, and streams the answer word by word.
/// </summary>
public sealed partial class FakeAiChatClient : IAiChatClient
{
    private readonly TimeSpan _delayBetweenChunks;

    public FakeAiChatClient() : this(TimeSpan.Zero)
    {
    }

    public FakeAiChatClient(TimeSpan delayBetweenChunks)
    {
        _delayBetweenChunks = delayBetweenChunks;
    }

    /// <summary>The requests the fake has received, newest last.</summary>
    public List<AiChatRequest> Requests { get; } = [];

    public static string Style(string text)
    {
        var match = FirstWord().Match(text);
        return match.Success
            ? string.Concat(text.AsSpan(0, match.Index), $"**{match.Value}**", text.AsSpan(match.Index + match.Length))
            : text;
    }

    /// <summary>The pieces the fake streams: the styled text split after each run of whitespace.</summary>
    public static IReadOnlyList<string> Chunk(string text) =>
        [.. Pieces().Matches(text).Select(match => match.Value)];

    public Task<AiChatCompletion> CompleteAsync(AiChatRequest request, CancellationToken cancellationToken)
    {
        Requests.Add(request);
        return Task.FromResult(AiChatCompletion.Success(Style(request.UserText)));
    }

    public Task<AiChatStream> OpenStreamAsync(AiChatRequest request, CancellationToken cancellationToken)
    {
        Requests.Add(request);
        return Task.FromResult(AiChatStream.Started(StreamAsync(Style(request.UserText), cancellationToken)));
    }

    private async IAsyncEnumerable<string> StreamAsync(string text, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        foreach (var piece in Chunk(text))
        {
            if (_delayBetweenChunks > TimeSpan.Zero)
            {
                await Task.Delay(_delayBetweenChunks, cancellationToken);
            }

            yield return piece;
        }
    }

    [GeneratedRegex(@"[\p{L}\p{N}]+")]
    private static partial Regex FirstWord();

    [GeneratedRegex(@"\S+\s*|\s+")]
    private static partial Regex Pieces();
}
