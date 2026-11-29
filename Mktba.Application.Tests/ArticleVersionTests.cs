using AutoMapper;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Mappings;
using Mktba.Application.Services;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;
using Mktba.Infrastructure.UnitOfWork;
using NSubstitute;

namespace Mktba.Application.Tests;

/// <summary>E-16 (#146): every save path of the editor's content moves the article's version, and a save based on an older one is refused.</summary>
public class ArticleVersionTests : IDisposable
{
    private readonly Infrastructure.Data.MktbaDbContext _context;
    private readonly ArticleContentService _content;
    private readonly ArticleRevisionService _revisions;
    private readonly ArticleService _articles;
    private readonly ParagraphService _paragraphs;

    public ArticleVersionTests()
    {
        _context = TestDbHelper.CreateInMemoryContext();
        var articleRepo = new ArticleRepository(_context);
        var uow = Substitute.For<IUnitOfWork>();
        uow.SaveChangesAsync().Returns(_ => _context.SaveChangesAsync());
        _content = new ArticleContentService(articleRepo, new ParagraphRepository(_context), uow, new TagRepository(_context), new ArticleDraftRepository(_context), TimeProvider.System);
        _revisions = new ArticleRevisionService(articleRepo, _content);
        var mapper = new MapperConfiguration(cfg => cfg.AddProfile<MappingProfile>(), NullLoggerFactory.Instance).CreateMapper();
        _articles = new ArticleService(articleRepo, mapper, TimeProvider.System, new RecordingSearchEngineNotifier(), new AuditLogRepository(_context));
        _paragraphs = new ParagraphService(new ParagraphRepository(_context), mapper);
    }

    public void Dispose() => _context.Dispose();

    private Task<ArticleContentDto> CreateAsync() =>
        _content.CreateArticleWithContentAsync(new ArticleContentCreateDto(
            "Намаз",
            null,
            [new ParagraphCreateDto { Order = 1, Opinions = [new OpinionCreateDto("Первый текст", true, [])] }],
            null,
            null,
            [],
            null), authorId: null);

    private async Task<ArticleContentDto> ReadAsync(int id)
    {
        _context.ChangeTracker.Clear();
        return await _content.GetContentByArticleIdAsync(id, TestViewers.Admin);
    }

    private static ArticleContentDto Edited(ArticleContentDto current, string text, int? expectedVersion) => current with
    {
        Paragraphs = [new ParagraphDto { Order = 1, Opinions = [new OpinionDto { Content = text, IsDefault = true }] }],
        ExpectedVersion = expectedVersion,
    };

    [Fact]
    public async Task A_new_article_starts_at_version_0_and_each_content_save_adds_one()
    {
        var created = await CreateAsync();
        created.Version.Should().Be(0);

        var loaded = await ReadAsync(created.Id);
        var (success, error, version) = await _content.SaveContentAsync(created.Id, Edited(loaded, "Второй", loaded.Version), authorId: null);

        success.Should().BeTrue(error?.Code);
        version.Should().Be(1);
        (await ReadAsync(created.Id)).Version.Should().Be(1);
    }

    [Fact]
    public async Task A_save_based_on_an_older_version_is_refused_and_changes_nothing()
    {
        var created = await CreateAsync();
        var mine = await ReadAsync(created.Id);
        var theirs = await ReadAsync(created.Id);
        (await _content.SaveContentAsync(created.Id, Edited(theirs, "Их правка", theirs.Version), null)).Success.Should().BeTrue();
        _context.ChangeTracker.Clear();

        var act = () => _content.SaveContentAsync(created.Id, Edited(mine, "Моя правка", mine.Version), null);

        (await act.Should().ThrowAsync<ConflictException>()).Which.Error.Code.Should().Be("article_version_conflict");
        var stored = await ReadAsync(created.Id);
        stored.Version.Should().Be(1);
        stored.Paragraphs.Single().Opinions.Single().Content.Should().Be("Их правка");
        (await _revisions.ListAsync(created.Id, TestViewers.Admin)).Should().HaveCount(2);
    }

    [Fact]
    public async Task A_save_without_an_expected_version_is_not_checked_but_still_moves_the_version()
    {
        var created = await CreateAsync();
        var stale = await ReadAsync(created.Id);
        (await _content.SaveContentAsync(created.Id, Edited(stale, "Раз", null), null)).Success.Should().BeTrue();
        _context.ChangeTracker.Clear();

        var (success, _, version) = await _content.SaveContentAsync(created.Id, Edited(stale, "Два", null), null);

        success.Should().BeTrue();
        version.Should().Be(2);
    }

    [Fact]
    public async Task A_rollback_moves_the_version_and_is_refused_when_based_on_an_older_one()
    {
        var created = await CreateAsync();
        var loaded = await ReadAsync(created.Id);
        (await _content.SaveContentAsync(created.Id, Edited(loaded, "Второй", 0), null)).Success.Should().BeTrue();
        _context.ChangeTracker.Clear();

        var stale = () => _revisions.RestoreAsync(created.Id, 1, null, null, TestViewers.Admin, expectedVersion: 0);
        await stale.Should().ThrowAsync<ConflictException>();
        _context.ChangeTracker.Clear();

        await _revisions.RestoreAsync(created.Id, 1, null, null, TestViewers.Admin, expectedVersion: 1);
        (await ReadAsync(created.Id)).Version.Should().Be(2);
    }

    [Fact]
    public async Task A_rename_moves_the_version_and_is_refused_when_based_on_an_older_one()
    {
        var created = await CreateAsync();
        _context.ChangeTracker.Clear();

        await _articles.UpdateAsync(created.Id, new ArticleUpdateDto { Title = "Новое имя", ExpectedVersion = 0 });
        _context.ChangeTracker.Clear();
        var stale = () => _articles.UpdateAsync(created.Id, new ArticleUpdateDto { Title = "Ещё одно", ExpectedVersion = 0 });

        await stale.Should().ThrowAsync<ConflictException>();
        var stored = await ReadAsync(created.Id);
        stored.Version.Should().Be(1);
        stored.Title.Should().Be("Новое имя");
    }

    [Fact]
    public async Task Writes_through_the_paragraph_endpoints_move_the_version()
    {
        var created = await CreateAsync();
        _context.ChangeTracker.Clear();

        var added = await _paragraphs.CreateAsync(new ParagraphCreateDto
        {
            ArticleId = created.Id,
            Order = 2,
            Opinions = [new OpinionCreateDto("Второй абзац", true, [])],
        });
        _context.ChangeTracker.Clear();
        await _paragraphs.DeleteAsync(added!.Id);

        (await ReadAsync(created.Id)).Version.Should().Be(2);
    }

    [Fact]
    public void The_version_is_a_concurrency_token_so_a_racing_save_fails()
    {
        _context.Model.FindEntityType(typeof(Article))!.FindProperty(nameof(Article.Version))!.IsConcurrencyToken.Should().BeTrue();
    }
}
