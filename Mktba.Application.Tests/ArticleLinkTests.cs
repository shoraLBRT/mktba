using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using NSubstitute;
using Mktba.Application.DTOs;
using Mktba.Application.Services;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;
using Mktba.Infrastructure.UnitOfWork;

namespace Mktba.Application.Tests;

/// <summary>O-11 (#155): internal links of the text, «упоминается в» and the suggested related articles.</summary>
public class ArticleLinkTests : IDisposable
{
    private readonly Infrastructure.Data.MktbaDbContext _context;
    private readonly ArticleContentService _service;

    public ArticleLinkTests()
    {
        _context = TestDbHelper.CreateInMemoryContext();
        var uow = Substitute.For<IUnitOfWork>();
        uow.SaveChangesAsync().Returns(_ => _context.SaveChangesAsync());
        _service = new ArticleContentService(new ArticleRepository(_context), new ParagraphRepository(_context), uow, new TagRepository(_context), new ArticleDraftRepository(_context), TimeProvider.System);
    }

    public void Dispose() => _context.Dispose();

    [Theory]
    [InlineData("См. [намаз](/namaz).", "namaz")]
    [InlineData("[Намаз](/Namaz?x=1#part) и [он же](/namaz)", "namaz")]
    [InlineData("[намаз][n]\n\n[n]: /namaz", "namaz")]
    [InlineData("[путь](</namaz-putnika>)", "namaz-putnika")]
    [InlineData("[кириллица](/%D0%BD%D0%B0%D0%BC%D0%B0%D0%B7)", "намаз")]
    [InlineData("[a](/a) [b](/b)", "a,b")]
    public void GivenArticleLinks_WhenExtracting_ThenTheirSlugsAreFound(string markdown, string expected)
    {
        ArticleLinkExtractor.Slugs([markdown]).Should().Equal(expected.Split(','));
    }

    [Theory]
    [InlineData("[сайт](https://example.com/namaz)")]
    [InlineData("[хост](//example.com)")]
    [InlineData("[поиск](/search) [тег](/tags/namaz) [автор](/authors/x) [en](/en/namaz)")]
    [InlineData("![картинка](/namaz)")]
    [InlineData("[файл](/files/a.png) [точка](/a.b)")]
    [InlineData("`[код](/namaz)`")]
    [InlineData("```\n[код](/namaz)\n```")]
    [InlineData("[якорь](#part) просто текст /namaz")]
    public void GivenNoArticleLink_WhenExtracting_ThenNothingIsFound(string markdown)
    {
        ArticleLinkExtractor.Slugs([markdown]).Should().BeEmpty();
    }

    [Fact]
    public async Task GivenPublishedArticleLinkingToAnother_WhenReadingTheTarget_ThenItIsMentionedIn()
    {
        var target = await CreateAsync("Намаз", "namaz");
        var source = await CreateAsync("Путник", "putnik", text: "Читайте [намаз](/namaz).");
        var draft = await CreateAsync("Черновик", "draft", text: "[намаз](/namaz)", publish: false);

        var content = await ReadAsync(target.Id);

        content.MentionedIn.Should().BeEquivalentTo([new ArticleLinkCardDto(source.Id, "Путник", "putnik")]);
        (await ReadAsync(source.Id)).MentionedIn.Should().BeNull();
        (await ReadAsync(draft.Id)).MentionedIn.Should().BeNull();
    }

    [Fact]
    public async Task GivenLinkToAnOldSlug_WhenReadingTheTarget_ThenItIsStillMentioned()
    {
        var target = await CreateAsync("Намаз", "namaz");
        var source = await CreateAsync("Путник", "putnik", text: "[намаз](/namaz)");
        var current = await ReadAsync(target.Id);
        _context.ChangeTracker.Clear();
        (await _service.UpdateContentAsync(target.Id, current with { Slug = "salat" }, authorId: null)).Success.Should().BeTrue();

        (await ReadAsync(target.Id)).MentionedIn!.Select(card => card.Id).Should().Equal(source.Id);
    }

    [Fact]
    public async Task GivenLinkRemovedFromTheText_WhenSaving_ThenTheMentionIsGone()
    {
        var target = await CreateAsync("Намаз", "namaz");
        var source = await CreateAsync("Путник", "putnik", text: "[намаз](/namaz)");
        var content = await ReadAsync(source.Id);
        content.Paragraphs.Single().Opinions.Single().Content = "Без ссылок, но [другая](/other).";
        _context.ChangeTracker.Clear();
        (await _service.UpdateContentAsync(source.Id, content, authorId: null)).Success.Should().BeTrue();

        (await ReadAsync(target.Id)).MentionedIn.Should().BeNull();
        (await _context.ArticleLinks.AsNoTracking().Where(link => link.ArticleId == source.Id).Select(link => link.TargetSlug).ToListAsync())
            .Should().Equal("other");
    }

    [Fact]
    public async Task GivenNoRelatedLinks_WhenReading_ThenArticlesSharingTagsAndSiblingsAreSuggested()
    {
        var parent = await CreateAsync("Молитва", "molitva");
        var article = await CreateAsync("Намаз", "namaz", parentId: parent.Id, tags: ["намаз", "сафар"]);
        var both = await CreateAsync("Путник", "putnik", tags: ["сафар", "намаз"]);
        var one = await CreateAsync("Сафар", "safar", tags: ["сафар"]);
        var sibling = await CreateAsync("Дуа", "dua", parentId: parent.Id);
        await CreateAsync("Скрытый", "hidden", tags: ["намаз"], publish: false);
        await CreateAsync("Ребёнок", "child", parentId: article.Id, tags: ["намаз"]);

        var content = await ReadAsync(article.Id);

        content.SuggestedLinks!.Select(card => card.Id).Should().Equal(both.Id, one.Id, sibling.Id);
    }

    [Fact]
    public async Task GivenRelatedLinks_WhenReading_ThenNothingIsSuggested()
    {
        var other = await CreateAsync("Путник", "putnik", tags: ["намаз"]);
        var article = await CreateAsync("Намаз", "namaz", tags: ["намаз"], related: other.Id);

        var content = await ReadAsync(article.Id);

        content.RelatedLinks.Should().ContainSingle();
        content.SuggestedLinks.Should().BeNull();
    }

    [Fact]
    public async Task GivenArticleSavedBeforeTheIndex_WhenBackfilling_ThenItsLinksAreIndexedOnce()
    {
        var source = await CreateAsync("Путник", "putnik", text: "[намаз](/namaz)");
        _context.ArticleLinks.RemoveRange(_context.ArticleLinks);
        (await _context.Articles.SingleAsync(article => article.Id == source.Id)).LinksIndexed = false;
        await _context.SaveChangesAsync();
        _context.ChangeTracker.Clear();

        (await ArticleLinkBackfill.RunAsync(_context)).Should().Be(1);
        (await ArticleLinkBackfill.RunAsync(_context)).Should().Be(0);

        (await _context.ArticleLinks.AsNoTracking().Select(link => link.TargetSlug).ToListAsync()).Should().Equal("namaz");
    }

    private async Task<ArticleContentDto> CreateAsync(
        string title,
        string slug,
        string text = "Текст",
        int? parentId = null,
        List<string>? tags = null,
        int? related = null,
        bool publish = true)
    {
        var created = await _service.CreateArticleWithContentAsync(new ArticleContentCreateDto(
            title,
            parentId,
            [new ParagraphCreateDto { Order = 1, Opinions = [new OpinionCreateDto(text, true, [])] }],
            null,
            null,
            tags,
            related is int relatedId ? [new ArticleRelatedLinkCreateDto(relatedId, 1)] : null,
            slug), authorId: null);
        if (publish)
        {
            (await _context.Articles.SingleAsync(article => article.Id == created.Id)).Status = ArticleStatus.Published;
            await _context.SaveChangesAsync();
        }

        _context.ChangeTracker.Clear();
        return created;
    }

    private async Task<ArticleContentDto> ReadAsync(int articleId)
    {
        _context.ChangeTracker.Clear();
        return await _service.GetContentByArticleIdAsync(articleId, TestViewers.Admin);
    }
}
