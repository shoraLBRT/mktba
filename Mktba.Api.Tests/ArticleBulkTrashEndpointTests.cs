using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Mktba.Application.DTOs;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>
/// A-02 follow-up (#198): bulk delete in the admin article table moves the selection to the trash, like a
/// single delete; a parent with children goes only with «Удалить вместе с дочерними статьями».
/// </summary>
public abstract class ArticleBulkTrashEndpointTests
{
    private readonly MktbaApiFactory _factory;

    protected ArticleBulkTrashEndpointTests(MktbaApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GivenNoWithChildren_WhenBulkTrashing_ThenAParentWithAnUnselectedChildIsRefusedPerItem()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var parent = await CreateArticleAsync(admin, $"Раздел {Guid.NewGuid():N}");
        var kept = await CreateArticleAsync(admin, $"Остаётся {Guid.NewGuid():N}", parent.Id);
        var single = await CreateArticleAsync(admin, $"Одна {Guid.NewGuid():N}");
        var section = await CreateArticleAsync(admin, $"Раздел целиком {Guid.NewGuid():N}");
        var onlyChild = await CreateArticleAsync(admin, $"Единственная {Guid.NewGuid():N}", section.Id);
        var request = new ArticleBulkTrashDto { Ids = [parent.Id, single.Id, section.Id, onlyChild.Id, int.MaxValue] };

        var preview = await PostAsync<ArticleBulkTrashPreviewDto>(admin, "/articles/bulk/trash/preview", request);
        preview.Articles.Select(item => (item.Id, item.Depth, item.Selected)).Should().Equal(
            (single.Id, 0, true), (section.Id, 0, true), (onlyChild.Id, 1, true));
        preview.Refused.Select(item => (item.Id, item.Code)).Should().Equal(
            (parent.Id, "article_has_children"), (int.MaxValue, "article_not_found"));
        (await admin.GetAsync($"/articles/{single.Id}/content")).StatusCode.Should().Be(HttpStatusCode.OK, "a preview changes nothing");

        var result = await PostAsync<ArticleBulkResultDto>(admin, "/articles/bulk/trash", request);

        result.Results.Select(item => (item.Id, item.Ok, item.Code)).Should().Equal(
            (parent.Id, false, "article_has_children"),
            (single.Id, true, null),
            (section.Id, true, null),
            (onlyChild.Id, true, null),
            (int.MaxValue, false, "article_not_found"));
        var trash = await admin.GetFromJsonAsync<List<ArticleTrashItemDto>>("/articles/trash", ApiJson.Options);
        trash!.Select(item => item.Id).Should().Contain([single.Id, section.Id, onlyChild.Id]).And.NotContain([parent.Id, kept.Id]);
        (await admin.GetAsync($"/articles/{kept.Id}/content")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GivenWithChildren_WhenBulkTrashing_ThenTheWholeSubtreeGoesToTheTrashAndComesBackTopDown()
    {
        var (admin, adminId) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var root = await CreateArticleAsync(admin, $"Корень {Guid.NewGuid():N}");
        var child = await CreateArticleAsync(admin, $"Дочерняя {Guid.NewGuid():N}", root.Id);
        var grandchild = await CreateArticleAsync(admin, $"Внучка {Guid.NewGuid():N}", child.Id);
        var request = new ArticleBulkTrashDto { Ids = [root.Id, grandchild.Id], WithChildren = true };

        var preview = await PostAsync<ArticleBulkTrashPreviewDto>(admin, "/articles/bulk/trash/preview", request);
        preview.Articles.Select(item => (item.Id, item.Depth, item.Selected)).Should().Equal(
            (root.Id, 0, true), (child.Id, 1, false), (grandchild.Id, 2, true));
        preview.Refused.Should().BeEmpty();

        var result = await PostAsync<ArticleBulkResultDto>(admin, "/articles/bulk/trash", request);

        result.Results.Select(item => (item.Id, item.Ok)).Should().Equal((root.Id, true), (grandchild.Id, true));
        var trash = await admin.GetFromJsonAsync<List<ArticleTrashItemDto>>("/articles/trash", ApiJson.Options);
        trash!.Select(item => item.Id).Should().Contain([root.Id, child.Id, grandchild.Id]);
        foreach (var id in new[] { root.Id, child.Id, grandchild.Id })
        {
            (await admin.GetAsync($"/articles/{id}/content")).StatusCode.Should().Be(HttpStatusCode.NotFound);
            var log = await admin.GetFromJsonAsync<AuditLogPageDto>($"/audit-log?articleId={id}", ApiJson.Options);
            log!.Items.Should().ContainSingle(entry => entry.Action == AuditAction.ArticleTrashed && entry.ActorId == adminId);
        }

        // Nothing was deleted for good: the subtree is restored top-down with its content and revisions.
        var early = await admin.PostAsync($"/articles/trash/{child.Id}/restore", null);
        (await ApiJson.ReadCodeAsync(early)).Should().Be("article_parent_in_trash");
        foreach (var id in new[] { root.Id, child.Id, grandchild.Id })
        {
            (await admin.PostAsync($"/articles/trash/{id}/restore", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        }

        var restored = await admin.GetFromJsonAsync<ArticleReadDto>($"/articles/{grandchild.Id}", ApiJson.Options);
        restored!.ParentArticleId.Should().Be(child.Id);
        (await admin.GetAsync($"/articles/{grandchild.Id}/revisions")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GivenTooManyIds_WhenBulkTrashing_ThenReturns400ArticleBulkTooMany()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var request = new ArticleBulkTrashDto { Ids = [.. Enumerable.Range(1_000_000, 101)] };

        foreach (var path in new[] { "/articles/bulk/trash/preview", "/articles/bulk/trash" })
        {
            var response = await admin.PostAsJsonAsync(path, request);
            response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            (await ApiJson.ReadCodeAsync(response)).Should().Be("article_bulk_too_many");
        }
    }

    [Fact]
    public async Task GivenAuthor_WhenBulkTrashing_ThenReturnsForbidden()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var created = await CreateArticleAsync(admin, $"Чужая {Guid.NewGuid():N}");
        var request = new ArticleBulkTrashDto { Ids = [created.Id] };

        (await author.PostAsJsonAsync("/articles/bulk/trash/preview", request)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await author.PostAsJsonAsync("/articles/bulk/trash", request)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await admin.GetAsync($"/articles/{created.Id}/content")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    private static async Task<T> PostAsync<T>(HttpClient client, string path, ArticleBulkTrashDto request)
    {
        var response = await client.PostAsJsonAsync(path, request);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<T>(ApiJson.Options))!;
    }

    private static async Task<ArticleContentDto> CreateArticleAsync(HttpClient client, string title, int? parentId = null)
    {
        var dto = new ArticleContentCreateDto(
            title, parentId, [new ParagraphCreateDto { Order = 1, Opinions = [new OpinionCreateDto("Текст", true, [])] }],
            null, null, null, null, null);
        var response = await client.PostAsJsonAsync("/articles/content", dto);
        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<ArticleContentDto>(ApiJson.Options))!;
    }

    /// <summary>On the InMemory provider.</summary>
    public sealed class InMemory(MktbaApiFactory factory) : ArticleBulkTrashEndpointTests(factory), IClassFixture<MktbaApiFactory>;

    /// <summary>On a real PostgreSQL database (X-07, #161): the subtree is saved in one transaction.</summary>
    public sealed class OnPostgres(PostgresApiFactory factory) : ArticleBulkTrashEndpointTests(factory), IClassFixture<PostgresApiFactory>;
}
