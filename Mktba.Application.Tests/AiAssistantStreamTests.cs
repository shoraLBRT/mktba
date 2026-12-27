using System.Net;
using System.Text;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Exceptions;
using Mktba.Application.Services;
using Mktba.Application.Services.Ai;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;
using Mktba.Infrastructure.UnitOfWork;

namespace Mktba.Application.Tests;

/// <summary>E-17 (#147): the AI assistant streams its answer through <see cref="IAiChatClient"/>.</summary>
public class AiAssistantStreamTests : IDisposable
{
    private readonly Infrastructure.Data.MktbaDbContext _context;
    private readonly FakeAiChatClient _ai = new();
    private readonly AdminService _service;

    public AiAssistantStreamTests()
    {
        _context = TestDbHelper.CreateInMemoryContext();
        _service = new AdminService(
            new ArticleRepository(_context),
            new ParagraphRepository(_context),
            new AiProviderSettingsRepository(_context),
            new UnitOfWork(_context),
            _ai,
            Options.Create(new AdminOptions()),
            NullLogger<AdminService>.Instance,
            new AuditLogRepository(_context),
            TimeProvider.System);
    }

    public void Dispose() => _context.Dispose();

    [Fact]
    public async Task GivenFreshInstall_WhenOpeningStream_ThenRefusesWithoutAskingTheProvider()
    {
        var result = await _service.OpenStyleStreamAsync("Текст");

        result.Error!.Code.Should().Be(AppErrors.AiProviderNotConfigured.Code);
        _ai.Requests.Should().BeEmpty();
    }

    [Fact]
    public async Task GivenDisabledProvider_WhenOpeningStream_ThenRefusesAsDisabled()
    {
        await SaveSettingsAsync(isEnabled: false);

        var result = await _service.OpenStyleStreamAsync("Текст");

        result.Error!.Code.Should().Be(AppErrors.AiDisabled.Code);
        _ai.Requests.Should().BeEmpty();
    }

    [Fact]
    public async Task GivenBlankText_WhenOpeningStream_ThenRefusesAsTextRequired()
    {
        await SaveSettingsAsync(isEnabled: true);

        var result = await _service.OpenStyleStreamAsync("  ");

        result.Error!.Code.Should().Be(AppErrors.AiTextRequired.Code);
    }

    [Fact]
    public async Task GivenConfiguredProvider_WhenOpeningStream_ThenStreamsTheStyledTextInPieces()
    {
        await SaveSettingsAsync(isEnabled: true);

        var result = await _service.OpenStyleStreamAsync("Первое слово и дальше");
        var pieces = await ReadAllAsync(result.Value!);

        pieces.Should().HaveCountGreaterThan(1);
        string.Concat(pieces).Should().Be("**Первое** слово и дальше");
        var request = _ai.Requests.Should().ContainSingle().Subject;
        request.Model.Should().Be("model");
        request.ApiKey.Should().Be("key");
        request.UserText.Should().Be("Первое слово и дальше");
        request.SystemPrompt.Should().NotBeNullOrWhiteSpace();
    }

    [Fact]
    public async Task GivenConfiguredProvider_WhenStylingWithoutStream_ThenUsesTheSameClient()
    {
        await SaveSettingsAsync(isEnabled: true);

        var result = await _service.StyleMarkdownAsync("Слово");

        result.Value!.StyledText.Should().Be("**Слово**");
        _ai.Requests.Should().ContainSingle();
    }

    [Fact]
    public async Task GivenEventStream_WhenReading_ThenYieldsDeltasUntilDone()
    {
        const string body =
            "data: {\"choices\":[{\"delta\":{\"role\":\"assistant\"}}]}\n\n"
            + "data: {\"choices\":[{\"delta\":{\"content\":\"При\"}}]}\n\n"
            + ": keep-alive\n\n"
            + "data: {\"choices\":[{\"delta\":{\"content\":\"вет\"}}]}\n\n"
            + "data: [DONE]\n\n"
            + "data: {\"choices\":[{\"delta\":{\"content\":\"после конца\"}}]}\n\n";
        var client = ClientAnswering(HttpStatusCode.OK, body, "text/event-stream");

        var stream = await client.OpenStreamAsync(Request(), CancellationToken.None);

        (await ReadAllAsync(stream.Chunks!)).Should().Equal("При", "вет");
    }

    [Fact]
    public async Task GivenProviderIgnoringStreamFlag_WhenReading_ThenYieldsTheWholeAnswerOnce()
    {
        var client = ClientAnswering(
            HttpStatusCode.OK, "{\"choices\":[{\"message\":{\"content\":\"Целиком\"}}]}", "application/json");

        var stream = await client.OpenStreamAsync(Request(), CancellationToken.None);

        (await ReadAllAsync(stream.Chunks!)).Should().Equal("Целиком");
    }

    [Fact]
    public async Task GivenProviderError_WhenOpeningStream_ThenFailsWithItsStatus()
    {
        var client = ClientAnswering(HttpStatusCode.Unauthorized, "{\"error\":{\"message\":\"bad key\"}}", "application/json");

        var stream = await client.OpenStreamAsync(Request(), CancellationToken.None);

        stream.IsSuccess.Should().BeFalse();
        stream.Error!.Code.Should().Be("ai_provider_request_failed");
        stream.Error.Params!["status"].Should().Be(401);
    }

    [Fact]
    public async Task GivenStreamRequest_WhenSending_ThenAsksForStreamAtTheChatCompletionsEndpoint()
    {
        var handler = new StubHandler(HttpStatusCode.OK, "data: [DONE]\n\n", "text/event-stream");
        var client = new OpenAiCompatibleChatClient(new StubFactory(handler), NullLogger<OpenAiCompatibleChatClient>.Instance);

        var stream = await client.OpenStreamAsync(Request(), CancellationToken.None);
        await ReadAllAsync(stream.Chunks!);

        handler.LastUri.Should().Be("https://example.test/v1/chat/completions");
        handler.LastBody.Should().Contain("\"stream\":true");
        handler.LastAuthorization.Should().Be("Bearer key");
    }

    [Theory]
    [InlineData("{\"choices\":[{\"delta\":{\"content\":\"a\"}}]}", "a")]
    [InlineData("{\"choices\":[]}", null)]
    [InlineData("{\"choices\":[{\"delta\":{}}]}", null)]
    [InlineData("not json", null)]
    public void TryExtractDelta_ReadsTheContentOfTheFirstChoice(string data, string? expected)
    {
        OpenAiCompatibleChatClient.TryExtractDelta(data).Should().Be(expected);
    }

    private static AiChatRequest Request() => new("https://example.test/v1", "key", "model", 0.1, "prompt", "text");

    private static OpenAiCompatibleChatClient ClientAnswering(HttpStatusCode status, string body, string mediaType) =>
        new(new StubFactory(new StubHandler(status, body, mediaType)), NullLogger<OpenAiCompatibleChatClient>.Instance);

    private static async Task<List<string>> ReadAllAsync(IAsyncEnumerable<string> chunks)
    {
        var list = new List<string>();
        await foreach (var chunk in chunks)
        {
            list.Add(chunk);
        }

        return list;
    }

    private async Task SaveSettingsAsync(bool isEnabled)
    {
        _context.AiProviderSettings.Add(new AiProviderSettings
        {
            BaseUrl = "https://example.test/v1",
            Model = "model",
            ApiKey = "key",
            IsEnabled = isEnabled,
        });
        await _context.SaveChangesAsync();
    }

    private sealed class StubFactory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    private sealed class StubHandler(HttpStatusCode status, string body, string mediaType) : HttpMessageHandler
    {
        public string? LastUri { get; private set; }
        public string? LastBody { get; private set; }
        public string? LastAuthorization { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            LastUri = request.RequestUri?.ToString();
            LastBody = request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken);
            LastAuthorization = request.Headers.Authorization?.ToString();
            return new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, mediaType) };
        }
    }
}
