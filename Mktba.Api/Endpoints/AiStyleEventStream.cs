using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Unicode;
using Mktba.Application.Exceptions;

namespace Mktba.Api.Endpoints;

/// <summary>
/// E-17 (#147): writes the AI's answer as server-sent events. Each piece is a <c>delta</c> event
/// (<c>{"text": "..."}</c>); the answer ends with <c>done</c>, or with <c>error</c> carrying the same
/// <c>code</c> and <c>params</c> as an API problem, so the client translates it the same way.
/// </summary>
public static class AiStyleEventStream
{
    public const string ContentType = "text/event-stream";

    // Cyrillic stays readable; JSON escapes line breaks, so an event never spans a blank line.
    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.Create(UnicodeRanges.All),
    };

    public static async Task WriteAsync(
        HttpResponse response,
        IAsyncEnumerable<string> chunks,
        ILogger logger,
        CancellationToken cancellationToken)
    {
        response.StatusCode = StatusCodes.Status200OK;
        response.ContentType = ContentType;
        response.Headers.CacheControl = "no-cache";
        // Keeps a reverse proxy (nginx) from buffering the stream.
        response.Headers["X-Accel-Buffering"] = "no";
        await response.StartAsync(cancellationToken);

        var hasText = false;
        AppError? failure = null;
        try
        {
            await foreach (var chunk in chunks.WithCancellation(cancellationToken))
            {
                hasText |= !string.IsNullOrWhiteSpace(chunk);
                await WriteEventAsync(response, "delta", new { text = chunk }, cancellationToken);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // The admin closed the dialog or stopped the answer: nobody is listening any more.
            return;
        }
        catch (Exception exception) when (exception is HttpRequestException or IOException or OperationCanceledException)
        {
            logger.LogWarning(exception, "AI provider stream was interrupted.");
            failure = AppErrors.AiProviderStreamInterrupted;
        }

        failure ??= hasText ? null : AppErrors.AiProviderEmptyResponse;
        if (failure is not null)
        {
            await WriteEventAsync(response, "error", new { code = failure.Code, @params = failure.Params }, cancellationToken);
            return;
        }

        await WriteEventAsync(response, "done", new { }, cancellationToken);
    }

    private static async Task WriteEventAsync(HttpResponse response, string name, object data, CancellationToken cancellationToken)
    {
        var json = JsonSerializer.Serialize(data, SerializerOptions);
        await response.WriteAsync($"event: {name}\ndata: {json}\n\n", cancellationToken);
        await response.Body.FlushAsync(cancellationToken);
    }
}
