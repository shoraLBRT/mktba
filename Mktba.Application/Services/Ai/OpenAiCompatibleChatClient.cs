using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Runtime.CompilerServices;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Mktba.Application.Exceptions;

namespace Mktba.Application.Services.Ai;

/// <summary>
/// The OpenAI-compatible chat-completions API (<c>{base}/v1/chat/completions</c>) of whichever
/// provider the admin configured (D8: there is no default). Streams with <c>stream: true</c> and
/// reads the server-sent events; a provider that ignores the flag and answers with one JSON body
/// is read as a single piece.
/// </summary>
public sealed class OpenAiCompatibleChatClient : IAiChatClient
{
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(110);

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ILogger<OpenAiCompatibleChatClient> _logger;

    public OpenAiCompatibleChatClient(IHttpClientFactory httpClientFactory, ILogger<OpenAiCompatibleChatClient> logger)
    {
        _httpClientFactory = httpClientFactory;
        _logger = logger;
    }

    public async Task<AiChatCompletion> CompleteAsync(AiChatRequest request, CancellationToken cancellationToken)
    {
        var client = CreateClient(request);
        using var response = await client.PostAsJsonAsync(
            BuildChatCompletionsEndpoint(request.BaseUrl), BuildPayload(request, stream: false), cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            return AiChatCompletion.Failure(await ReadFailureAsync(response, cancellationToken));
        }

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        var text = TryExtractContent(json.RootElement);
        return string.IsNullOrWhiteSpace(text)
            ? AiChatCompletion.Failure(AppErrors.AiProviderEmptyResponse)
            : AiChatCompletion.Success(text);
    }

    public async Task<AiChatStream> OpenStreamAsync(AiChatRequest request, CancellationToken cancellationToken)
    {
        var client = CreateClient(request);
        var message = new HttpRequestMessage(HttpMethod.Post, BuildChatCompletionsEndpoint(request.BaseUrl))
        {
            Content = JsonContent.Create(BuildPayload(request, stream: true)),
        };
        message.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));

        HttpResponseMessage response;
        try
        {
            response = await client.SendAsync(message, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        }
        finally
        {
            message.Dispose();
        }

        if (!response.IsSuccessStatusCode)
        {
            using (response)
            {
                return AiChatStream.Failure(await ReadFailureAsync(response, cancellationToken));
            }
        }

        return AiChatStream.Started(ReadChunksAsync(response, cancellationToken));
    }

    private HttpClient CreateClient(AiChatRequest request)
    {
        var client = _httpClientFactory.CreateClient();
        client.Timeout = RequestTimeout;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", request.ApiKey);
        return client;
    }

    private static object BuildPayload(AiChatRequest request, bool stream) => new
    {
        model = request.Model,
        temperature = request.Temperature,
        stream,
        messages = new object[]
        {
            new { role = "system", content = request.SystemPrompt },
            new { role = "user", content = request.UserText },
        },
    };

    private async Task<AppError> ReadFailureAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        var error = await response.Content.ReadAsStringAsync(cancellationToken);
        _logger.LogWarning(
            "AI provider request failed. StatusCode: {StatusCode}, Response: {Response}",
            (int)response.StatusCode,
            error);
        return AppErrors.AiProviderRequestFailed((int)response.StatusCode, ExtractProviderErrorMessage(error));
    }

    private static async IAsyncEnumerable<string> ReadChunksAsync(
        HttpResponseMessage response,
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        using (response)
        {
            if (response.Content.Headers.ContentType?.MediaType is not "text/event-stream")
            {
                var whole = TryExtractContentFromJson(await response.Content.ReadAsStringAsync(cancellationToken));
                if (!string.IsNullOrEmpty(whole))
                {
                    yield return whole;
                }

                yield break;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var reader = new StreamReader(stream);
            while (await reader.ReadLineAsync(cancellationToken) is { } line)
            {
                if (!line.StartsWith("data:", StringComparison.Ordinal))
                {
                    continue;
                }

                var data = line["data:".Length..].Trim();
                if (data == "[DONE]")
                {
                    yield break;
                }

                var delta = TryExtractDelta(data);
                if (!string.IsNullOrEmpty(delta))
                {
                    yield return delta;
                }
            }
        }
    }

    /// <summary>The text of one streamed event (<c>choices[0].delta.content</c>), or null.</summary>
    internal static string? TryExtractDelta(string data)
    {
        try
        {
            using var json = JsonDocument.Parse(data);
            if (!json.RootElement.TryGetProperty("choices", out var choices)
                || choices.ValueKind != JsonValueKind.Array
                || choices.GetArrayLength() == 0)
            {
                return null;
            }

            return choices[0].TryGetProperty("delta", out var delta)
                && delta.TryGetProperty("content", out var content)
                && content.ValueKind == JsonValueKind.String
                    ? content.GetString()
                    : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string? TryExtractContentFromJson(string body)
    {
        try
        {
            using var json = JsonDocument.Parse(body);
            return TryExtractContent(json.RootElement);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    internal static string BuildChatCompletionsEndpoint(string baseUrl)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        return trimmed.EndsWith("/v1", StringComparison.OrdinalIgnoreCase)
            ? $"{trimmed}/chat/completions"
            : $"{trimmed}/v1/chat/completions";
    }

    internal static string ExtractProviderErrorMessage(string rawError)
    {
        if (string.IsNullOrWhiteSpace(rawError))
        {
            return "empty provider response";
        }

        try
        {
            using var document = JsonDocument.Parse(rawError);
            var root = document.RootElement;

            if (root.TryGetProperty("error", out var errorElement))
            {
                if (errorElement.ValueKind == JsonValueKind.String)
                {
                    return errorElement.GetString() ?? "provider error";
                }

                if (errorElement.TryGetProperty("message", out var messageElement) && messageElement.ValueKind == JsonValueKind.String)
                {
                    return messageElement.GetString() ?? "provider error";
                }
            }

            if (root.TryGetProperty("message", out var rootMessage) && rootMessage.ValueKind == JsonValueKind.String)
            {
                return rootMessage.GetString() ?? "provider error";
            }
        }
        catch (JsonException)
        {
            // Fallback to plain text below.
        }

        const int maxLength = 400;
        return rawError.Length <= maxLength ? rawError : rawError[..maxLength];
    }

    internal static string? TryExtractContent(JsonElement root)
    {
        if (!root.TryGetProperty("choices", out var choices) || choices.ValueKind != JsonValueKind.Array || choices.GetArrayLength() == 0)
        {
            return null;
        }

        var firstChoice = choices[0];
        if (!firstChoice.TryGetProperty("message", out var message) || !message.TryGetProperty("content", out var content))
        {
            return null;
        }

        if (content.ValueKind == JsonValueKind.String)
        {
            return content.GetString();
        }

        if (content.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        var parts = new List<string>();
        foreach (var item in content.EnumerateArray())
        {
            if (item.TryGetProperty("type", out var type) && type.ValueKind == JsonValueKind.String && type.GetString() != "text")
            {
                continue;
            }

            if (item.TryGetProperty("text", out var textElement) && textElement.ValueKind == JsonValueKind.String)
            {
                parts.Add(textElement.GetString() ?? string.Empty);
            }
        }

        return string.Concat(parts);
    }
}
