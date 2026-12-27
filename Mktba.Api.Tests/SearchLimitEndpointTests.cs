using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>What protects the database: the cap on searches running at once and the journal entry of the demo cleanup.</summary>
public sealed class SearchLimitEndpointTests : IClassFixture<PostgresApiFactory>
{
    private readonly PostgresApiFactory _factory;

    public SearchLimitEndpointTests(PostgresApiFactory factory) => _factory = factory;

    [Fact]
    public async Task GivenMoreSearchesAtOnceThanTheQueueHolds_WhenTheyArrive_ThenTheRestAreToldToComeBack()
    {
        await using var limited = _factory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("RateLimiting:Search:Concurrency", "1");
            builder.UseSetting("RateLimiting:Search:Queue", "0");
        });
        var client = limited.CreateClient();

        var statuses = await Task.WhenAll(Enumerable.Range(0, 40).Select(async _ => (await client.GetAsync("/search?q=намаз")).StatusCode));

        statuses.Should().Contain(HttpStatusCode.OK).And.Contain(HttpStatusCode.TooManyRequests);
        statuses.Should().OnlyContain(status => status == HttpStatusCode.OK || status == HttpStatusCode.TooManyRequests);
        (await client.GetAsync("/search?q=намаз")).StatusCode.Should().Be(HttpStatusCode.OK, "the place is free again");
    }

    [Fact]
    public async Task GivenArticles_WhenAnAdminRemovesAllContent_ThenTheJournalSaysWhoAndHowMany()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        (await admin.PostAsJsonAsync("/articles/content", new { title = "Лишняя", locale = "ru", paragraphs = Array.Empty<object>() })).EnsureSuccessStatusCode();

        (await admin.PostAsync("/admin/cleanup", content: null)).EnsureSuccessStatusCode();

        var log = await admin.GetFromJsonAsync<JsonElement>("/audit-log?action=ContentDeleted");
        var entry = log.GetProperty("items").EnumerateArray().Should().ContainSingle().Subject;
        entry.GetProperty("fromValue").GetString().Should().Be("1");
        entry.GetProperty("actor").GetProperty("id").GetInt32().Should().BePositive();
    }
}
