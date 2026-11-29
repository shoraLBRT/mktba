using Mktba.Domain.Entities;

namespace Mktba.Application.DTOs
{
    /// <summary>
    /// The whole content of the site as one file (A-09, #150): the article tree with paragraphs, opinions,
    /// citations, tags, slugs and translation groups, the scholar opinions and the sources they use.
    /// Ids are not kept: <c>key</c> fields are the ids of the exporting site and only link the entries of
    /// the file to each other. Uploaded images travel as their URLs inside the Markdown and the SEO
    /// fields, never as files.
    /// </summary>
    public record ContentExportDto(
        string Format,
        int Version,
        DateTime ExportedAt,
        List<ExportSchoolDto>? Schools,
        List<ExportSourceDto>? Sources,
        List<ExportArticleDto>? Articles
    );

    /// <summary>A scholar opinion (a custom school); the four system schools are referred to by slug only.</summary>
    public record ExportSchoolDto(
        string Slug,
        string Name,
        string ShortName,
        string? ScholarName = null,
        string? ScholarYears = null,
        string? Description = null
    );

    public record ExportSourceDto(
        int Key,
        SourceKind Kind,
        string Title,
        string? Author = null,
        string? Details = null,
        string? Url = null
    );

    /// <summary>
    /// One article. <see cref="ParentKey"/> and <see cref="TranslatedFromKey"/> are keys of other
    /// articles of the file; <see cref="TranslationGroup"/> only shows which articles are versions of each
    /// other (an import starts new groups and joins them through <see cref="TranslatedFromKey"/>).
    /// </summary>
    public record ExportArticleDto(
        int Key,
        string Locale,
        string Slug,
        string Title,
        int? ParentKey,
        int Order,
        string? TranslationGroup,
        int? TranslatedFromKey,
        ArticleStatus Status,
        string? Summary,
        List<string>? Tags,
        ArticleInfoboxCreateDto? Infobox,
        ArticleSeoDto? Seo,
        List<ExportParagraphDto>? Paragraphs,
        List<int>? RelatedKeys
    );

    /// <summary>The same shape as <c>scripts/demo-content.json</c>: order, opinions with school slugs.</summary>
    public record ExportParagraphDto(int Order, List<ExportOpinionDto>? Opinions);

    public record ExportOpinionDto(
        string Content,
        bool IsDefault,
        List<string>? SchoolSlugs,
        List<ExportCitationDto>? Sources = null
    );

    public record ExportCitationDto(int SourceKey, string? Locator = null);

    /// <summary>What an import does with an article whose slug the site already has in its language.</summary>
    public enum ContentImportConflictMode
    {
        /// <summary>Keep the site's article and leave the file's one out; children and translations attach to the site's article.</summary>
        Skip = 0,

        /// <summary>Create the file's article as a copy under a new slug.</summary>
        Copy = 1,
    }

    public record ContentImportRequestDto(
        ContentExportDto Content,
        ContentImportConflictMode Mode = ContentImportConflictMode.Skip,
        bool DryRun = true
    );

    /// <param name="Reason"><c>slug_taken</c> (an article of the site has it; resolved by the mode), <c>slug_changed</c> (reserved, invalid or an old slug of another article: always created under a new slug).</param>
    /// <param name="ExistingArticleId">The site's article with that slug, for <c>slug_taken</c>.</param>
    public record ContentImportConflictDto(int Key, string Locale, string Slug, string Title, string Reason, int? ExistingArticleId);

    /// <param name="Code">The error code of the refused article (an API error code, or <c>content_import_parent_missing</c>).</param>
    public record ContentImportFailureDto(int Key, string Title, string Code);

    /// <summary>
    /// The plan (<see cref="DryRun"/>) or the outcome of an import. In a dry run <see cref="Created"/> counts
    /// the articles that would be created; the content of each article is checked only by the import itself.
    /// </summary>
    public record ContentImportResultDto(
        bool DryRun,
        ContentImportConflictMode Mode,
        int Articles,
        int Created,
        int Skipped,
        int Failed,
        int SchoolsCreated,
        int SchoolsReused,
        int SourcesCreated,
        int SourcesReused,
        int RelatedLinks,
        List<ContentImportConflictDto> Conflicts,
        List<ContentImportFailureDto> Failures
    );
}
