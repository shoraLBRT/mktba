using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Mktba.Application.DTOs;
using Mktba.Application.Services.SearchVisibility;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Api.Tests;

/// <summary>
/// N-10 (#152): <c>GET /analytics/search-visibility</c> (admins) and
/// <c>GET /analytics/articles/{id}/search-visibility</c> (as the article's statistics).
/// </summary>
public sealed class SearchVisibilityEndpointTests : IClassFixture<MktbaApiFactory>
{
    private readonly MktbaApiFactory _factory;

    public SearchVisibilityEndpointTests(MktbaApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GivenAnAdminAndNoEngineConnected_WhenAsking_ThenGetsBothEnginesAsNotConnectedWithWhatWasImported()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var day = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-2);
        var query = "запрос " + Guid.NewGuid().ToString("N")[..8];
        using (var scope = _factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<MktbaDbContext>();
            dbContext.SearchVisibilityDays.Add(new SearchVisibilityDay
            {
                Engine = SearchEngine.Google, Day = day, Impressions = 1_000_000, Clicks = 1, ImportedAtUtc = DateTime.UtcNow,
            });
            dbContext.SearchVisibilityRows.Add(new SearchVisibilityRow
            {
                Engine = SearchEngine.Google, Day = day, Kind = SearchVisibilityRowKind.Query, Text = query, Impressions = 900_000, Clicks = 1,
            });
            await dbContext.SaveChangesAsync();
        }

        var result = await admin.GetFromJsonAsync<SearchVisibilityDto>("/analytics/search-visibility?days=7", ApiJson.Options);

        result!.Days.Should().Be(7);
        result.Engines.Select(e => (e.Engine, e.Connected, e.Demo)).Should().Equal(
            (SearchEngine.Yandex, false, false),
            (SearchEngine.Google, false, false));
        var google = result.Engines[1];
        google.Totals.Impressions.Should().BeGreaterThanOrEqualTo(1_000_000);
        google.TopQueries.Should().Contain(q => q.Query == query);
    }

    [Fact]
    public async Task GivenAConnectedEngine_WhenAsking_ThenItIsShownAsConnected()
    {
        await using var factory = new MktbaApiFactory
        {
            SearchVisibilityProviders = [new FakeSearchVisibilityProvider(SearchEngine.Yandex, _ => new SearchVisibilityDayData(new SearchVisibilityStat(string.Empty, 0, 0, null), [], []), isDemo: false)],
        };
        var (admin, _) = await RoleClients.CreateAsync(factory, UserRole.Admin);

        var result = await admin.GetFromJsonAsync<SearchVisibilityDto>("/analytics/search-visibility", ApiJson.Options);

        result!.Engines.Select(e => (e.Engine, e.Connected)).Should().Equal((SearchEngine.Yandex, true), (SearchEngine.Google, false));
    }

    [Fact]
    public async Task GivenAnAuthor_WhenAskingForTheSite_ThenIsForbidden()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);

        var response = await author.GetAsync("/analytics/search-visibility");

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task GivenAWrongRange_WhenAsking_ThenIsABadRequest()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        var response = await admin.GetAsync("/analytics/search-visibility?from=2026-03-10&to=2026-03-01");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task GivenTheAuthor_WhenAskingAboutTheirArticle_ThenGetsItsPagesPerEngine()
    {
        var (author, authorId) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var articleId = await SeedArticleAsync(authorId, ArticleStatus.Published, impressions: 70);

        var result = await author.GetFromJsonAsync<ArticleSearchVisibilityDto>($"/analytics/articles/{articleId}/search-visibility?days=7", ApiJson.Options);

        result!.ArticleId.Should().Be(articleId);
        result.Engines.Select(e => e.Engine).Should().Equal(SearchEngine.Yandex, SearchEngine.Google);
        result.Engines[0].Totals.Impressions.Should().Be(70);
        result.Engines[1].Totals.Impressions.Should().Be(0);
    }

    [Fact]
    public async Task GivenAnotherAuthor_WhenAskingAboutAPublishedArticle_ThenIsForbidden()
    {
        var (_, authorId) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (other, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var articleId = await SeedArticleAsync(authorId, ArticleStatus.Published, impressions: 1);

        var response = await other.GetAsync($"/analytics/articles/{articleId}/search-visibility");

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task GivenAnUnknownArticle_WhenAsking_ThenItIsNotFound()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        var response = await admin.GetAsync("/analytics/articles/987654321/search-visibility");

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    private async Task<int> SeedArticleAsync(int authorId, ArticleStatus status, int impressions)
    {
        using var scope = _factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<MktbaDbContext>();
        var key = Guid.NewGuid().ToString("N")[..12];
        var article = new Article { Title = "Статья " + key, Slug = "article-" + key, Status = status, AuthorId = authorId };
        dbContext.Articles.Add(article);
        await dbContext.SaveChangesAsync();

        dbContext.SearchVisibilityRows.Add(new SearchVisibilityRow
        {
            Engine = SearchEngine.Yandex,
            Day = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-2),
            Kind = SearchVisibilityRowKind.Page,
            Text = "/article-" + key,
            ArticleId = article.Id,
            Impressions = impressions,
            Clicks = 1,
        });
        await dbContext.SaveChangesAsync();
        return article.Id;
    }
}
