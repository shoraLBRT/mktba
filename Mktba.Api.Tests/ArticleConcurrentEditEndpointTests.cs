using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Mktba.Application.DTOs;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Api.Tests;

/// <summary>E-16 (#146): who else is editing an article, and a save based on an older version refused with 409.</summary>
public sealed class ArticleConcurrentEditEndpointTests : IClassFixture<MktbaApiFactory>
{
    private readonly MktbaApiFactory _factory;

    public ArticleConcurrentEditEndpointTests(MktbaApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GivenTwoEditorsOfOneArticle_WhenBothReport_ThenEachSeesTheOtherByDisplayNameUntilTheyLeave()
    {
        var (author, authorId) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (admin, adminId) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        await SetDisplayNameAsync(authorId, "Айша");
        var article = await CreateArticleAsync(author, "Статья для двоих");

        var first = await ReportAsync(author, article.Id);
        var second = await ReportAsync(admin, article.Id);
        var firstAgain = await ReportAsync(author, article.Id);
        var leave = await admin.DeleteAsync($"/articles/{article.Id}/editing");
        var afterLeave = await ReportAsync(author, article.Id);

        first.OtherEditors.Should().BeEmpty();
        first.HeartbeatSeconds.Should().Be(30);
        second.OtherEditors.Should().ContainSingle().Which.Should().Match<ArticleEditorPresenceDto>(e => e.UserId == authorId && e.DisplayName == "Айша");
        firstAgain.OtherEditors.Should().ContainSingle().Which.UserId.Should().Be(adminId);
        leave.StatusCode.Should().Be(HttpStatusCode.NoContent);
        afterLeave.OtherEditors.Should().BeEmpty();
    }

    [Fact]
    public async Task GivenAnotherAuthorsDraft_WhenAnAuthorReportsEditingIt_ThenNotFound()
    {
        var (owner, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (stranger, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var article = await CreateArticleAsync(owner, "Чужой черновик");

        var put = await stranger.PutAsync($"/articles/{article.Id}/editing", null);

        put.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task GivenASaveSinceTheEditorLoaded_WhenTheEditorSaves_ThenConflictAndTheOtherSaveStays()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var article = await CreateArticleAsync(author, "Спорная статья");
        var loaded = await author.GetFromJsonAsync<ArticleContentDto>($"/articles/{article.Id}/content", ApiJson.Options);

        var theirs = await admin.PutAsJsonAsync($"/articles/{article.Id}/content", Edited(loaded!, "Правка администратора"));
        var mine = await author.PutAsJsonAsync($"/articles/{article.Id}/content", Edited(loaded!, "Правка автора"));
        var stored = await author.GetFromJsonAsync<ArticleContentDto>($"/articles/{article.Id}/content", ApiJson.Options);

        loaded!.Version.Should().Be(0);
        theirs.StatusCode.Should().Be(HttpStatusCode.NoContent, await theirs.Content.ReadAsStringAsync());
        theirs.Headers.ETag!.Tag.Should().Be("\"1\"");
        mine.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await mine.Content.ReadAsStringAsync()).Should().Contain("article_version_conflict");
        stored!.Version.Should().Be(1);
        stored.Paragraphs.Single().Opinions.Single().Content.Should().Be("Правка администратора");
    }

    [Fact]
    public async Task GivenTheVersionFromTheLastSave_WhenSavedAgain_ThenItIsAccepted()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var article = await CreateArticleAsync(author, "Статья в два сохранения");

        var first = await author.PutAsJsonAsync($"/articles/{article.Id}/content", Edited(article, "Первая правка"));
        var version = int.Parse(first.Headers.ETag!.Tag.Trim('"'));
        var second = await author.PutAsJsonAsync($"/articles/{article.Id}/content", Edited(article, "Вторая правка") with { ExpectedVersion = version });

        second.StatusCode.Should().Be(HttpStatusCode.NoContent, await second.Content.ReadAsStringAsync());
        second.Headers.ETag!.Tag.Should().Be("\"2\"");
    }

    [Fact]
    public async Task GivenAStaleVersion_WhenAnAdminRenamesOrRollsBack_ThenConflict()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var article = await CreateArticleAsync(admin, "Статья для отката");
        (await admin.PutAsJsonAsync($"/articles/{article.Id}/content", Edited(article, "Правка"))).EnsureSuccessStatusCode();

        // #188: a rename is a content save of the new title.
        var rename = await admin.PutAsJsonAsync($"/articles/{article.Id}/content", article with { Title = "Новое имя", ExpectedVersion = 0 });
        var restore = await admin.PostAsJsonAsync($"/articles/{article.Id}/revisions/1/restore", new ArticleRevisionRestoreDto(null, ExpectedVersion: 0));

        rename.StatusCode.Should().Be(HttpStatusCode.Conflict);
        restore.StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    private static ArticleContentDto Edited(ArticleContentDto current, string text) => current with
    {
        Paragraphs = [new ParagraphDto { Id = current.Paragraphs[0].Id, Order = 1, Opinions = [new OpinionDto { Content = text, IsDefault = true }] }],
        ExpectedVersion = current.Version,
    };

    private static async Task<ArticleEditingDto> ReportAsync(HttpClient client, int articleId)
    {
        var response = await client.PutAsync($"/articles/{articleId}/editing", null);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        return (await response.Content.ReadFromJsonAsync<ArticleEditingDto>(ApiJson.Options))!;
    }

    private async Task SetDisplayNameAsync(int userId, string name)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<MktbaDbContext>();
        var user = await db.Users.FindAsync(userId);
        user!.DisplayName = name;
        user.Slug = $"editor-{userId}";
        await db.SaveChangesAsync();
    }

    private static async Task<ArticleContentDto> CreateArticleAsync(HttpClient client, string title)
    {
        var dto = new ArticleContentCreateDto(
            title, null, [new ParagraphCreateDto { Order = 1, Opinions = [new OpinionCreateDto("Текст", true, [])] }],
            null, null, null, null, null);
        var response = await client.PostAsJsonAsync("/articles/content", dto);
        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        return (await response.Content.ReadFromJsonAsync<ArticleContentDto>(ApiJson.Options))!;
    }
}
