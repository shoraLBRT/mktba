using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using NSubstitute;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Services;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;
using Mktba.Infrastructure.Repositories;
using Mktba.Infrastructure.UnitOfWork;

namespace Mktba.Application.Tests;

/// <summary>A-09 (#150): the content exported as one JSON file and imported into another site, and one article as Markdown.</summary>
public class ContentTransferTests : IDisposable
{
    private const int AdminId = 1;
    private static readonly ArticleViewer Admin = new(AdminId, EditsAnyArticle: true, ReviewsArticles: true);

    private readonly List<MktbaDbContext> _contexts = [];

    public void Dispose()
    {
        foreach (var context in _contexts) context.Dispose();
    }

    private sealed record Site(MktbaDbContext Context, ArticleContentService Content, ContentTransferService Transfer);

    private Site NewSite()
    {
        var context = TestDbHelper.CreateInMemoryContext();
        _contexts.Add(context);
        context.Schools.Add(new School { Slug = "hanafi", Name = "Ханафитский", ShortName = "Ханафи", IsSystem = true });
        context.SaveChanges();
        var uow = Substitute.For<IUnitOfWork>();
        uow.SaveChangesAsync().Returns(_ => context.SaveChangesAsync());
        var articles = new ArticleRepository(context);
        var audit = new AuditLogRepository(context);
        var content = new ArticleContentService(articles, new ParagraphRepository(context), uow, new TagRepository(context), new ArticleDraftRepository(context), TimeProvider.System);
        var schools = new SchoolRepository(context);
        var sources = new SourceRepository(context);
        var transfer = new ContentTransferService(
            articles, schools, sources, content,
            new SchoolService(schools, articles, audit, TimeProvider.System),
            new SourceService(sources, audit, TimeProvider.System),
            audit, TimeProvider.System);
        return new Site(context, content, transfer);
    }

    private static ParagraphCreateDto Plain(int order, string text, params OpinionSourceDto[] sources)
        => new() { Order = order, Opinions = [new OpinionCreateDto(text, true, [], [.. sources])] };

    private static Task<ArticleContentDto> CreateAsync(
        Site site, string title, int? parentId = null, string? slug = null, string? locale = null, int? translationOf = null,
        List<ParagraphCreateDto>? paragraphs = null, List<string>? tags = null, List<ArticleRelatedLinkCreateDto>? related = null)
        => site.Content.CreateArticleWithContentAsync(new ArticleContentCreateDto(
            title, parentId, paragraphs ?? [Plain(1, $"Текст: {title}")], null, "Кратко", tags, related,
            Slug: slug, Locale: locale, TranslationOfId: translationOf), AdminId, Admin);

    /// <summary>A small site: a section with two children (one citing a source, one in a block of opinions with a scholar's opinion) and an English translation.</summary>
    private async Task<(Site Site, ContentExportDto File)> ExportedSiteAsync()
    {
        var site = NewSite();
        var source = await new SourceService(new SourceRepository(site.Context), new AuditLogRepository(site.Context), TimeProvider.System)
            .CreateAsync(new SourceWriteDto(SourceKind.HadithCollection, "Сахих", "аль-Бухари", null, null));
        var scholar = new School { Slug = "scholar-ibn-taymiya", Name = "Ибн Таймия", ShortName = "ИТ", IsSystem = false };
        site.Context.Schools.Add(scholar);
        await site.Context.SaveChangesAsync();
        var hanafi = site.Context.Schools.Single(s => s.Slug == "hanafi").Id;

        var section = await CreateAsync(site, "Молитва", slug: "molitva");
        var first = await CreateAsync(site, "Время молитвы", section.Id, slug: "vremya", tags: ["Фикх"],
            paragraphs: [Plain(1, "Пять раз в день", new OpinionSourceDto(source.Id, "№ 1"))]);
        var second = await CreateAsync(site, "Омовение", section.Id, slug: "omovenie",
            paragraphs:
            [
                new ParagraphCreateDto
                {
                    Order = 1,
                    Opinions = [new OpinionCreateDto("Ханафиты: так", true, [hanafi]), new OpinionCreateDto("Ибн Таймия: иначе", false, [scholar.Id])],
                },
            ],
            related: [new ArticleRelatedLinkCreateDto(first.Id, 1)]);
        await CreateAsync(site, "Prayer", slug: "prayer", locale: "en", translationOf: section.Id);
        site.Context.ChangeTracker.Clear();

        // A link to an article created later: the import needs a second pass for it.
        var firstContent = await site.Content.GetContentByArticleIdAsync(first.Id, Admin);
        site.Context.ChangeTracker.Clear();
        (await site.Content.UpdateContentAsync(first.Id, firstContent with
        {
            RelatedLinks = [new ArticleRelatedLinkDto(0, second.Id, string.Empty, 1)],
        }, AdminId)).Success.Should().BeTrue();
        site.Context.ChangeTracker.Clear();

        return (site, await site.Transfer.ExportAsync(AdminId));
    }

    [Fact]
    public async Task GivenSite_WhenExported_ThenFileHasTreeTranslationsSchoolsAndCitedSources()
    {
        var (site, file) = await ExportedSiteAsync();

        file.Format.Should().Be(ContentTransferService.FormatName);
        file.Articles!.Select(a => a.Slug).Should().Equal("molitva", "vremya", "omovenie", "prayer");
        var section = file.Articles![0];
        file.Articles[1].ParentKey.Should().Be(section.Key);
        file.Articles[3].TranslatedFromKey.Should().Be(section.Key);
        file.Articles[3].Locale.Should().Be("en");
        file.Articles[1].Tags.Should().Equal("Фикх");
        file.Articles[1].Paragraphs![0].Opinions![0].Sources.Should().ContainSingle().Which.Locator.Should().Be("№ 1");
        file.Articles[2].Paragraphs![0].Opinions!.Select(o => o.SchoolSlugs!.Single()).Should().Equal("hanafi", "scholar-ibn-taymiya");
        file.Schools.Should().ContainSingle().Which.Slug.Should().Be("scholar-ibn-taymiya");
        file.Sources.Should().ContainSingle().Which.Title.Should().Be("Сахих");
        site.Context.AuditLogEntries.Should().ContainSingle(e => e.Action == AuditAction.ContentExported && e.FromValue == "json");
    }

    [Fact]
    public async Task GivenExportedFile_WhenImportedIntoEmptySite_ThenEverythingIsCreatedAsDraftsThroughTheRegularSave()
    {
        var (_, file) = await ExportedSiteAsync();
        var target = NewSite();

        var result = await target.Transfer.ImportAsync(new ContentImportRequestDto(file, DryRun: false), AdminId);

        result.Should().BeEquivalentTo(new
        {
            DryRun = false, Articles = 4, Created = 4, Skipped = 0, Failed = 0,
            SchoolsCreated = 1, SchoolsReused = 0, SourcesCreated = 1, SourcesReused = 0, RelatedLinks = 2,
        });
        target.Context.ChangeTracker.Clear();
        var articles = await target.Context.Articles.Include(a => a.Revisions).ToListAsync();
        articles.Should().OnlyContain(a => a.Status == ArticleStatus.Draft && a.Revisions.Count >= 1);
        var section = articles.Single(a => a.Slug == "molitva");
        articles.Single(a => a.Slug == "vremya").ParentArticleId.Should().Be(section.Id);
        articles.Single(a => a.Slug == "prayer").TranslationGroupId.Should().Be(section.TranslationGroupId);

        var vremya = await target.Content.GetContentByArticleIdAsync(articles.Single(a => a.Slug == "vremya").Id, Admin);
        vremya.Tags.Should().Equal("Фикх");
        vremya.Sources!.Single().Title.Should().Be("Сахих");
        vremya.RelatedLinks!.Single().RelatedArticleSlug.Should().Be("omovenie");
        var omovenie = await target.Content.GetContentByArticleIdAsync(articles.Single(a => a.Slug == "omovenie").Id, Admin);
        omovenie.Paragraphs.Single().Opinions.Should().HaveCount(2);
        omovenie.RelatedLinks!.Single().RelatedArticleSlug.Should().Be("vremya");
        target.Context.AuditLogEntries.Should().ContainSingle(e => e.Action == AuditAction.ContentImported && e.FromValue == "skip");
    }

    [Fact]
    public async Task GivenSiteWithTheSameSlugs_WhenDryRun_ThenConflictsAreListedAndNothingIsWritten()
    {
        var (site, file) = await ExportedSiteAsync();
        var before = await site.Context.Articles.CountAsync();

        var result = await site.Transfer.ImportAsync(new ContentImportRequestDto(file), AdminId);

        result.DryRun.Should().BeTrue();
        result.Skipped.Should().Be(4);
        result.Created.Should().Be(0);
        result.SchoolsReused.Should().Be(1);
        result.SourcesReused.Should().Be(1);
        result.Conflicts.Should().HaveCount(4).And.OnlyContain(c => c.Reason == "slug_taken" && c.ExistingArticleId != null);
        (await site.Context.Articles.CountAsync()).Should().Be(before);
        site.Context.AuditLogEntries.Should().NotContain(e => e.Action == AuditAction.ContentImported);
    }

    [Fact]
    public async Task GivenTakenSlug_WhenSkipMode_ThenSiteArticleIsKeptAndNewChildAttachesToIt()
    {
        var site = NewSite();
        var existing = await CreateAsync(site, "Молитва (своя)", slug: "molitva");
        site.Context.ChangeTracker.Clear();
        var file = new ContentExportDto(ContentTransferService.FormatName, ContentTransferService.FormatVersion, DateTime.UtcNow, null, null,
        [
            Article(10, "molitva", "Молитва"),
            Article(11, "novaya", "Новая", parentKey: 10),
        ]);

        var result = await site.Transfer.ImportAsync(new ContentImportRequestDto(file, DryRun: false), AdminId);

        result.Skipped.Should().Be(1);
        result.Created.Should().Be(1);
        site.Context.ChangeTracker.Clear();
        site.Context.Articles.Single(a => a.Id == existing.Id).Title.Should().Be("Молитва (своя)");
        site.Context.Articles.Single(a => a.Slug == "novaya").ParentArticleId.Should().Be(existing.Id);
    }

    [Fact]
    public async Task GivenTakenOrReservedSlug_WhenCopyMode_ThenCopiesGetNewSlugs()
    {
        var site = NewSite();
        await CreateAsync(site, "Молитва", slug: "molitva");
        site.Context.ChangeTracker.Clear();
        var file = new ContentExportDto(ContentTransferService.FormatName, ContentTransferService.FormatVersion, DateTime.UtcNow, null, null,
            [Article(1, "molitva", "Молитва"), Article(2, "search", "Поиск")]);

        var result = await site.Transfer.ImportAsync(new ContentImportRequestDto(file, ContentImportConflictMode.Copy, DryRun: false), AdminId);

        result.Created.Should().Be(2);
        result.Conflicts.Select(c => c.Reason).Should().Equal("slug_taken", "slug_changed");
        site.Context.ChangeTracker.Clear();
        site.Context.Articles.Select(a => a.Slug).Should().BeEquivalentTo("molitva", "molitva-2", "poisk");
    }

    [Fact]
    public async Task GivenInvalidArticle_WhenImported_ThenItAndItsChildrenFailAndTheRestGoOn()
    {
        var site = NewSite();
        var file = new ContentExportDto(ContentTransferService.FormatName, ContentTransferService.FormatVersion, DateTime.UtcNow, null, null,
            [Article(1, "pustoy", " "), Article(2, "rebenok", "Ребёнок", parentKey: 1), Article(3, "drugaya", "Другая")]);

        var result = await site.Transfer.ImportAsync(new ContentImportRequestDto(file, DryRun: false), AdminId);

        result.Created.Should().Be(1);
        result.Failures.Select(f => f.Code).Should().Equal("article_title_required", "content_import_parent_missing");
    }

    [Theory]
    [InlineData("wrong", 1)]
    [InlineData(ContentTransferService.FormatName, 2)]
    public async Task GivenUnknownFormat_WhenImported_ThenRefused(string format, int version)
    {
        var site = NewSite();
        var act = () => site.Transfer.ImportAsync(new ContentImportRequestDto(new ContentExportDto(format, version, DateTime.UtcNow, null, null, [])), AdminId);

        (await act.Should().ThrowAsync<ValidationException>()).Which.Error.Code.Should().Be("content_import_format_invalid");
    }

    [Fact]
    public async Task GivenBrokenReferences_WhenImported_ThenRefusedBeforeAnythingIsWritten()
    {
        var site = NewSite();
        var loop = new ContentExportDto(ContentTransferService.FormatName, ContentTransferService.FormatVersion, DateTime.UtcNow, null, null,
            [Article(1, "a", "А", parentKey: 2), Article(2, "b", "Б", parentKey: 1)]);
        var missingSource = new ContentExportDto(ContentTransferService.FormatName, ContentTransferService.FormatVersion, DateTime.UtcNow, null, null,
            [Article(1, "a", "А") with { Paragraphs = [new ExportParagraphDto(1, [new ExportOpinionDto("Т", true, [], [new ExportCitationDto(99)])])] }]);
        var unknownSchool = new ContentExportDto(ContentTransferService.FormatName, ContentTransferService.FormatVersion, DateTime.UtcNow, null, null,
            [Article(1, "a", "А") with { Paragraphs = [new ExportParagraphDto(1, [new ExportOpinionDto("Т", true, ["nobody"])])] }]);

        foreach (var file in new[] { loop, missingSource, unknownSchool })
        {
            var act = () => site.Transfer.ImportAsync(new ContentImportRequestDto(file, DryRun: false), AdminId);
            (await act.Should().ThrowAsync<ValidationException>()).Which.Error.Code.Should().Be("content_import_reference_invalid");
        }

        (await site.Context.Articles.CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task GivenArticle_WhenExportedAsMarkdown_ThenFrontMatterIsQuotedAndOpinionsAreSections()
    {
        var (site, file) = await ExportedSiteAsync();
        var id = file.Articles!.Single(a => a.Slug == "omovenie").Key;

        var (fileName, markdown) = await site.Transfer.ExportMarkdownAsync(id, AdminId);

        fileName.Should().Be("ru-omovenie.md");
        markdown.Should().StartWith("---\ntitle: \"Омовение\"\nslug: \"omovenie\"\nlocale: \"ru\"\nstatus: \"Draft\"\nparent: \"molitva\"\n");
        markdown.Should().Contain("### Мнение: Ханафитский (по умолчанию)\n\nХанафиты: так\n");
        markdown.Should().Contain("### Мнение: Ибн Таймия\n\nИбн Таймия: иначе\n");
        site.Context.AuditLogEntries.Should().Contain(e => e.Action == AuditAction.ContentExported && e.FromValue == "markdown" && e.ArticleId == id);
    }

    private static ExportArticleDto Article(int key, string slug, string title, int? parentKey = null) =>
        new(key, "ru", slug, title, parentKey, 0, null, null, ArticleStatus.Published, null, null, null, null,
            [new ExportParagraphDto(1, [new ExportOpinionDto($"Текст {slug}", true, [])])], null);
}
