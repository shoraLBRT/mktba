using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using FluentAssertions;
using Mktba.Application.DTOs;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>
/// O-15 (#157): anonymous GETs of public endpoints are revalidated by a weak ETag (304 on a match, a new
/// tag after a publish); everything signed in, protected or failed is <c>no-store</c>.
/// </summary>
public sealed class HttpCachingTests : IClassFixture<MktbaApiFactory>
{
    private readonly MktbaApiFactory _factory;

    public HttpCachingTests(MktbaApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GivenAnAnonymousRead_WhenRevalidatedWithItsETag_ThenAnswers304UntilAPublishChangesIt()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var reader = _factory.CreateClient();

        using var first = await reader.GetAsync("/articles/recent");
        first.StatusCode.Should().Be(HttpStatusCode.OK);
        first.Headers.CacheControl!.ToString().Should().Be("public, no-cache");
        first.Headers.Vary.Should().Contain("Authorization");
        var etag = first.Headers.ETag!;
        etag.IsWeak.Should().BeTrue();

        using var unchanged = await GetAsync(reader, "/articles/recent", etag);
        unchanged.StatusCode.Should().Be(HttpStatusCode.NotModified);
        (await unchanged.Content.ReadAsByteArrayAsync()).Should().BeEmpty();
        unchanged.Headers.ETag.Should().Be(etag);

        var article = await CreateArticleAsync(admin, "Кеш после публикации");
        await ApiJson.PublishAsync(admin, article.Id);

        using var fresh = await GetAsync(reader, "/articles/recent", etag);
        fresh.StatusCode.Should().Be(HttpStatusCode.OK);
        fresh.Headers.ETag.Should().NotBe(etag);
        var recent = (await fresh.Content.ReadFromJsonAsync<RecentArticlesDto>(ApiJson.Options))!;
        recent.New.Select(item => item.Id).Should().Contain(article.Id);
    }

    [Fact]
    public async Task GivenASignedInRead_WhenAnswered_ThenItIsNoStoreWithoutAnETag()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        using var publicEndpoint = await admin.GetAsync("/articles/recent");
        using var protectedEndpoint = await admin.GetAsync("/auth/me");

        foreach (var response in new[] { publicEndpoint, protectedEndpoint })
        {
            response.StatusCode.Should().Be(HttpStatusCode.OK);
            response.Headers.CacheControl!.NoStore.Should().BeTrue();
            response.Headers.ETag.Should().BeNull();
        }
    }

    [Theory]
    [InlineData("/auth/me", HttpStatusCode.Unauthorized)]
    [InlineData("/authors/no-such-author-o15", HttpStatusCode.NotFound)]
    [InlineData("/articles/recent?locale=fr", HttpStatusCode.BadRequest)]
    [InlineData("/auth/status", HttpStatusCode.OK)]
    public async Task GivenAFailureOrASessionEndpoint_WhenAnsweredAnonymously_ThenItIsNoStore(string path, HttpStatusCode status)
    {
        using var response = await _factory.CreateClient().GetAsync(path);

        response.StatusCode.Should().Be(status);
        response.Headers.CacheControl!.NoStore.Should().BeTrue();
        response.Headers.ETag.Should().BeNull();
    }

    private static async Task<HttpResponseMessage> GetAsync(HttpClient client, string path, EntityTagHeaderValue etag)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.IfNoneMatch.Add(etag);
        return await client.SendAsync(request);
    }

    private static async Task<ArticleContentDto> CreateArticleAsync(HttpClient client, string title)
    {
        var dto = new ArticleContentCreateDto(
            title, null, [new ParagraphCreateDto { Order = 1, Opinions = [new OpinionCreateDto("Текст", true, [])] }],
            null, null, null, null, null);
        var response = await client.PostAsJsonAsync("/articles/content", dto);
        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<ArticleContentDto>(ApiJson.Options))!;
    }
}
