using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Mktba.Application.DTOs;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>O-14 (#156): <c>GET /articles/feed</c> lists the articles of the Atom feed, to anyone.</summary>
public sealed class ArticleFeedEndpointTests : IClassFixture<MktbaApiFactory>
{
    private readonly MktbaApiFactory _factory;

    public ArticleFeedEndpointTests(MktbaApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GivenPublishedEditedAndDraftArticles_WhenAnonymousReadsFeed_ThenPublishedAreListedLatestChangeFirstWithDescriptionAndAuthor()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        (await admin.PutAsJsonAsync("/profile", new UserProfileWriteDto("Автор ленты", null, null, null, null, null, null), ApiJson.Options))
            .StatusCode.Should().Be(HttpStatusCode.OK);
        var described = await CreateArticleAsync(admin, "Лента с описанием", "Текст", new ArticleSeoDto(null, "Описание для ленты", null, false));
        await ApiJson.PublishAsync(admin, described.Id);
        var ayah = await CreateArticleAsync(admin, "Лента с аятом", "> [!ayah] Коран, 112:1\n> Скажи: Он — Аллах Единый", null);
        await ApiJson.PublishAsync(admin, ayah.Id);
        var edited = await CreateArticleAsync(admin, "Лента правленая", "Текст", null);
        await ApiJson.PublishAsync(admin, edited.Id);
        var update = await admin.PutAsJsonAsync($"/articles/{edited.Id}/content", Edited(edited, "Лента правленая после публикации"));
        update.StatusCode.Should().Be(HttpStatusCode.NoContent);
        var draft = await CreateArticleAsync(admin, "Лента черновик", "Текст", null);

        var response = await _factory.CreateClient().GetAsync("/articles/feed");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var feed = (await response.Content.ReadFromJsonAsync<List<ArticleFeedEntryDto>>(ApiJson.Options))!;
        feed.Select(entry => entry.Id).Should().Contain([described.Id, ayah.Id, edited.Id]).And.NotContain(draft.Id);
        feed.Should().BeInDescendingOrder(entry => entry.UpdatedAt);
        feed[0].Id.Should().Be(edited.Id);
        feed[0].Title.Should().Be("Лента правленая после публикации");
        feed.Single(entry => entry.Id == described.Id).Summary.Should().Be("Описание для ленты");
        feed.Single(entry => entry.Id == ayah.Id).Summary.Should().NotContain("[!ayah]").And.Contain("Скажи");
        feed.Single(entry => entry.Id == described.Id).Authors.Should().Equal("Автор ленты");
    }

    [Fact]
    public async Task GivenUnsupportedLocale_WhenReadingFeed_ThenReturns400WithLocaleUnsupportedCode()
    {
        var response = await _factory.CreateClient().GetAsync("/articles/feed?locale=fr");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ApiJson.ReadCodeAsync(response)).Should().Be("locale_unsupported");
    }

    private static ArticleContentDto Edited(ArticleContentDto created, string title) => created with
    {
        Title = title,
        Paragraphs = [new ParagraphDto { Id = created.Paragraphs[0].Id, Order = 1, Opinions = [new OpinionDto { Content = title, IsDefault = true }] }],
    };

    private static async Task<ArticleContentDto> CreateArticleAsync(HttpClient client, string title, string text, ArticleSeoDto? seo)
    {
        var dto = new ArticleContentCreateDto(
            title, null, [new ParagraphCreateDto { Order = 1, Opinions = [new OpinionCreateDto(text, true, [])] }],
            null, null, null, null, null, Seo: seo);
        var response = await client.PostAsJsonAsync("/articles/content", dto);
        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<ArticleContentDto>(ApiJson.Options))!;
    }
}
