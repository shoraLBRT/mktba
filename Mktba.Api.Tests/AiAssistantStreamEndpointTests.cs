using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Runtime.CompilerServices;
using FluentAssertions;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Mktba.Application.DTOs;
using Mktba.Application.Services.Ai;

namespace Mktba.Api.Tests;

/// <summary>E-17 (#147): <c>POST /admin/ai-style/stream</c> streams the AI's answer as server-sent events.</summary>
public sealed class AiAssistantStreamEndpointTests
{
    [Fact]
    public async Task GivenConfiguredProvider_WhenStreaming_ThenSendsDeltaEventsAndDone()
    {
        await using var factory = new MktbaApiFactory();
        await using var app = factory.WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services => services.AddScoped<IAiChatClient, FakeAiChatClient>()));
        var client = await RegisterAdminWithProviderAsync(app);

        var response = await client.PostAsJsonAsync("/admin/ai-style/stream", new { Text = "Первое слово" });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Content.Headers.ContentType!.MediaType.Should().Be("text/event-stream");
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("event: delta\ndata: {\"text\":\"**Первое** \"}\n\n");
        body.Should().Contain("event: delta\ndata: {\"text\":\"слово\"}\n\n");
        body.Should().EndWith("event: done\ndata: {}\n\n");
    }

    [Fact]
    public async Task GivenProviderStoppingMidAnswer_WhenStreaming_ThenEndsWithInterruptedError()
    {
        await using var factory = new MktbaApiFactory();
        await using var app = factory.WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services => services.AddScoped<IAiChatClient, BreakingAiChatClient>()));
        var client = await RegisterAdminWithProviderAsync(app);

        var response = await client.PostAsJsonAsync("/admin/ai-style/stream", new { Text = "Текст" });

        var body = await response.Content.ReadAsStringAsync();
        body.Should().StartWith("event: delta\ndata: {\"text\":\"Нач\"}\n\n");
        body.Should().EndWith("event: error\ndata: {\"code\":\"ai_provider_stream_interrupted\",\"params\":null}\n\n");
    }

    private static async Task<HttpClient> RegisterAdminWithProviderAsync(Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> factory)
    {
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/auth/register", new { Email = "admin@mktba.test", Password = "Test-password-1" });
        var auth = await response.Content.ReadFromJsonAsync<AdminAuthResponseDto>(ApiJson.Options);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth!.AccessToken);

        var saved = await client.PutAsJsonAsync("/admin/ai-settings", new UpdateAiProviderSettingsDto
        {
            BaseUrl = "https://example.test/v1",
            Model = "model",
            ApiKey = "key",
            IsEnabled = true,
        });
        saved.EnsureSuccessStatusCode();
        return client;
    }

    private sealed class BreakingAiChatClient : IAiChatClient
    {
        public Task<AiChatCompletion> CompleteAsync(AiChatRequest request, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        public Task<AiChatStream> OpenStreamAsync(AiChatRequest request, CancellationToken cancellationToken) =>
            Task.FromResult(AiChatStream.Started(BreakAsync(cancellationToken)));

        private static async IAsyncEnumerable<string> BreakAsync([EnumeratorCancellation] CancellationToken cancellationToken)
        {
            yield return "Нач";
            await Task.Yield();
            throw new HttpRequestException("connection reset");
        }
    }
}
