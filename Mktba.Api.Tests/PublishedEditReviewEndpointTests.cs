using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Mktba.Application.DTOs;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>
/// A-04b (#253, D4): an author's edit of a Published article waits for review — readers keep the
/// published revision until a reviewer approves the edit; a return keeps them there.
/// </summary>
public sealed class PublishedEditReviewEndpointTests : IClassFixture<MktbaApiFactory>
{
    private readonly MktbaApiFactory _factory;

    public PublishedEditReviewEndpointTests(MktbaApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GivenAnAuthorEditsAPublishedArticle_WhenReadersReadIt_ThenTheyGetThePublishedTextUntilApproval()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var reader = _factory.CreateClient();
        var article = await CreateArticleAsync(author, "Правка на проверке");
        await ApiJson.PublishAsync(admin, article.Id);

        await SaveTextAsync(author, article.Id, "Новый текст");

        (await ReadTextAsync(reader, article.Slug!)).Should().Be("Текст");
        var editor = await ReadForEditAsync(author, article.Id);
        editor.Paragraphs[0].Opinions[0].Content.Should().Be("Новый текст");
        editor.PendingEdit.Should().BeEquivalentTo(new ArticlePendingEditDto(2, 1));
        (await ReadForEditAsync(author, article.Id, edit: false)).Paragraphs[0].Opinions[0].Content.Should().Be("Текст");
        var read = await admin.GetFromJsonAsync<ArticleReadDto>($"/articles/{article.Id}", ApiJson.Options);
        read!.Status.Should().Be(ArticleStatus.Published);

        var item = (await QueueAsync(admin)).Single(entry => entry.Id == article.Id);
        item.IsEditOfPublished.Should().BeTrue();
        item.LatestRevisionNumber.Should().Be(2);
        item.PublishedRevisionNumber.Should().Be(1);
        item.SubmittedAt.Should().NotBeNull();

        var approve = await admin.PostAsJsonAsync($"/articles/{article.Id}/pending-edit/approve", new { revisionNumber = 2 });
        approve.StatusCode.Should().Be(HttpStatusCode.OK);

        (await ReadTextAsync(reader, article.Slug!)).Should().Be("Новый текст");
        (await QueueAsync(admin)).Should().NotContain(entry => entry.Id == article.Id);
        (await ReadForEditAsync(author, article.Id)).PendingEdit.Should().BeNull();
        var revisions = await admin.GetFromJsonAsync<List<ArticleRevisionSummaryDto>>($"/articles/{article.Id}/revisions", ApiJson.Options);
        revisions!.Single(revision => revision.IsPublished).Number.Should().Be(2);
    }

    [Fact]
    public async Task GivenAReviewerReturnsTheEdit_WhenTheAuthorReadsIt_ThenReadersStayOnThePublishedTextAndTheCommentIsThere()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var reader = _factory.CreateClient();
        var article = await CreateArticleAsync(author, "Правку вернули");
        await ApiJson.PublishAsync(admin, article.Id);
        await SaveTextAsync(author, article.Id, "Спорный текст");

        var returned = await admin.PostAsJsonAsync(
            $"/articles/{article.Id}/pending-edit/return", new { revisionNumber = 2, comment = "Нужен источник" });

        returned.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ReadTextAsync(reader, article.Slug!)).Should().Be("Текст");
        (await QueueAsync(admin)).Should().NotContain(entry => entry.Id == article.Id);
        var editor = await ReadForEditAsync(author, article.Id);
        editor.Paragraphs[0].Opinions[0].Content.Should().Be("Спорный текст");
        editor.PendingEdit!.ReturnComment.Should().Be("Нужен источник");
        editor.PendingEdit.ReturnedAt.Should().NotBeNull();

        var again = await admin.PostAsJsonAsync($"/articles/{article.Id}/pending-edit/return", new { revisionNumber = 2 });
        again.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await ApiJson.ReadCodeAsync(again)).Should().Be("article_pending_edit_not_found");

        await SaveTextAsync(author, article.Id, "Текст с источником");
        (await QueueAsync(admin)).Should().Contain(entry => entry.Id == article.Id);
        (await ReadForEditAsync(author, article.Id)).PendingEdit!.ReturnedAt.Should().BeNull();
    }

    [Fact]
    public async Task GivenANewerRevisionThanTheReviewerRead_WhenApproving_ThenReturns409AndReadersKeepThePublishedText()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var reader = _factory.CreateClient();
        var article = await CreateArticleAsync(author, "Правка во время проверки");
        await ApiJson.PublishAsync(admin, article.Id);
        await SaveTextAsync(author, article.Id, "Первая правка");
        await SaveTextAsync(author, article.Id, "Вторая правка");

        var response = await admin.PostAsJsonAsync($"/articles/{article.Id}/pending-edit/approve", new { revisionNumber = 2 });

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await ApiJson.ReadCodeAsync(response)).Should().Be("article_pending_edit_changed");
        (await ReadTextAsync(reader, article.Slug!)).Should().Be("Текст");
    }

    [Fact]
    public async Task GivenNoPendingEdit_WhenApproving_ThenReturns404()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var article = await CreateArticleAsync(admin, "Нечего одобрять");
        await ApiJson.PublishAsync(admin, article.Id);

        var response = await admin.PostAsJsonAsync($"/articles/{article.Id}/pending-edit/approve", new { revisionNumber = 1 });

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await ApiJson.ReadCodeAsync(response)).Should().Be("article_pending_edit_not_found");
    }

    [Fact]
    public async Task GivenAnAdminEditsAPublishedArticle_WhenReadersReadIt_ThenTheEditIsLiveAndNotInTheQueue()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var reader = _factory.CreateClient();
        var article = await CreateArticleAsync(admin, "Правка администратора");
        await ApiJson.PublishAsync(admin, article.Id);

        await SaveTextAsync(admin, article.Id, "Сразу на сайте");

        (await ReadTextAsync(reader, article.Slug!)).Should().Be("Сразу на сайте");
        (await QueueAsync(admin)).Should().NotContain(entry => entry.Id == article.Id);
        (await ReadForEditAsync(admin, article.Id)).PendingEdit.Should().BeNull();
    }

    [Fact]
    public async Task GivenAPendingEdit_WhenTheArticleIsArchived_ThenTheWorkingCopyBecomesTheEdit()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var article = await CreateArticleAsync(author, "Снята с публикации с правкой");
        await ApiJson.PublishAsync(admin, article.Id);
        await SaveTextAsync(author, article.Id, "Неопубликованная правка");

        (await admin.PostAsJsonAsync($"/articles/{article.Id}/status", new { status = "Archived" })).StatusCode.Should().Be(HttpStatusCode.OK);

        var content = await ReadForEditAsync(admin, article.Id, edit: false);
        content.Paragraphs[0].Opinions[0].Content.Should().Be("Неопубликованная правка");
        content.PendingEdit.Should().BeNull();
    }

    [Fact]
    public async Task GivenAFreshArticleAndLiveSaves_WhenReadersReadIt_ThenEditCountIsTheSavesAfterCreation()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var reader = _factory.CreateClient();
        var article = await CreateArticleAsync(admin, "Счётчик правок");
        await ApiJson.PublishAsync(admin, article.Id);

        (await ReadEditCountAsync(reader, article.Slug!)).Should().Be(0);

        await SaveTextAsync(admin, article.Id, "Первая правка");
        await SaveTextAsync(admin, article.Id, "Вторая правка");

        (await ReadEditCountAsync(reader, article.Slug!)).Should().Be(2);
    }

    [Fact]
    public async Task GivenAPendingEdit_WhenTheArticleIsRead_ThenEditCountLeavesItOutUntilApproval()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var reader = _factory.CreateClient();
        var article = await CreateArticleAsync(author, "Счётчик без неодобренной правки");
        await SaveTextAsync(author, article.Id, "Правка черновика");
        (await ReadForEditAsync(author, article.Id)).EditCount.Should().Be(1);
        await ApiJson.PublishAsync(admin, article.Id);

        await SaveTextAsync(author, article.Id, "Правка на проверке");

        (await ReadEditCountAsync(reader, article.Slug!)).Should().Be(1);
        (await ReadForEditAsync(author, article.Id)).EditCount.Should().Be(1);

        (await admin.PostAsJsonAsync($"/articles/{article.Id}/pending-edit/approve", new { revisionNumber = 3 }))
            .StatusCode.Should().Be(HttpStatusCode.OK);
        (await ReadEditCountAsync(reader, article.Slug!)).Should().Be(2);
    }

    [Fact]
    public async Task GivenAnAuthor_WhenApprovingAnEdit_ThenReturnsForbidden()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);

        var response = await author.PostAsJsonAsync("/articles/1/pending-edit/approve", new { revisionNumber = 1 });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    private static async Task<List<ReviewQueueItemDto>> QueueAsync(HttpClient admin)
        => (await admin.GetFromJsonAsync<List<ReviewQueueItemDto>>("/articles/review-queue", ApiJson.Options))!;

    private static async Task<int?> ReadEditCountAsync(HttpClient reader, string slug)
        => (await reader.GetFromJsonAsync<ArticleContentDto>($"/articles/by-slug/{slug}/content", ApiJson.Options))!.EditCount;

    private static async Task<string> ReadTextAsync(HttpClient reader, string slug)
    {
        var content = await reader.GetFromJsonAsync<ArticleContentDto>($"/articles/by-slug/{slug}/content", ApiJson.Options);
        return content!.Paragraphs[0].Opinions[0].Content;
    }

    private static async Task<ArticleContentDto> ReadForEditAsync(HttpClient client, int articleId, bool edit = true)
        => (await client.GetFromJsonAsync<ArticleContentDto>(
            $"/articles/{articleId}/content" + (edit ? "?edit=true" : ""), ApiJson.Options))!;

    private static async Task<ArticleContentDto> CreateArticleAsync(HttpClient client, string title)
    {
        var dto = new ArticleContentCreateDto(
            title, null, [new ParagraphCreateDto { Order = 1, Opinions = [new OpinionCreateDto("Текст", true, [])] }],
            null, null, null, null, null);
        var response = await client.PostAsJsonAsync("/articles/content", dto);
        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<ArticleContentDto>(ApiJson.Options))!;
    }

    /// <summary>Saves the editor's read of the article with its one opinion's text replaced.</summary>
    private static async Task SaveTextAsync(HttpClient client, int articleId, string text)
    {
        var current = await ReadForEditAsync(client, articleId);
        var paragraph = current.Paragraphs[0];
        var update = current with
        {
            Paragraphs =
            [
                new ParagraphDto
                {
                    Id = paragraph.Id,
                    Order = 1,
                    Opinions = [new OpinionDto { Id = paragraph.Opinions[0].Id, Content = text, IsDefault = true }],
                },
            ],
            ExpectedVersion = current.Version,
            PendingEdit = null,
        };
        var response = await client.PutAsJsonAsync($"/articles/{articleId}/content", update, ApiJson.Options);
        response.StatusCode.Should().Be(HttpStatusCode.NoContent);
    }
}
