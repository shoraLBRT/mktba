using System.Text;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services;

/// <summary>
/// Export and import of the site's content (A-09, #150; defaults chosen by the agent, open for the owner
/// in #150). The export is one JSON file (<see cref="ContentExportDto"/>) or one article as Markdown with
/// front matter. The import reads that JSON file and creates everything through the regular services —
/// <see cref="ArticleContentService"/> (validation, slugs and reserved slugs, tags, a revision per article),
/// <see cref="SchoolService"/> and <see cref="SourceService"/> — never by writing tables directly. It never
/// overwrites or deletes anything on the site: an article whose slug the site has is skipped or created as
/// a copy (<see cref="ContentImportConflictMode"/>), and every imported article starts as a Draft.
/// </summary>
public class ContentTransferService
{
    public const string FormatName = "mktba-content";
    public const int FormatVersion = 1;

    /// <summary>The largest body the import endpoint reads.</summary>
    public const long MaxImportBytes = 20 * 1024 * 1024;
    public const int MaxArticles = 2000;
    public const int MaxSources = 5000;
    public const int MaxSchools = 500;

    /// <summary>The revision comment of an imported article.</summary>
    public const string ImportComment = "Импорт из файла";

    private readonly ArticleRepository _articles;
    private readonly SchoolRepository _schools;
    private readonly SourceRepository _sources;
    private readonly ArticleContentService _content;
    private readonly SchoolService _schoolService;
    private readonly SourceService _sourceService;
    private readonly AuditLogRepository _auditLog;
    private readonly TimeProvider _clock;

    public ContentTransferService(
        ArticleRepository articles,
        SchoolRepository schools,
        SourceRepository sources,
        ArticleContentService content,
        SchoolService schoolService,
        SourceService sourceService,
        AuditLogRepository auditLog,
        TimeProvider clock)
    {
        _articles = articles;
        _schools = schools;
        _sources = sources;
        _content = content;
        _schoolService = schoolService;
        _sourceService = sourceService;
        _auditLog = auditLog;
        _clock = clock;
    }

    // ── Export ──────────────────────────────────────────────────────────────

    /// <summary>
    /// Every article outside the trash, in every language and status, parents before their children and
    /// siblings in their order; the scholar opinions; the sources some article cites. Audit-logged.
    /// </summary>
    public async Task<ContentExportDto> ExportAsync(int? actorId, CancellationToken cancellationToken = default)
    {
        var parents = await _articles.GetParentIdsAsync(cancellationToken);
        var loaded = new List<Article>(parents.Count);
        foreach (var id in parents.Keys)
        {
            if (await _articles.GetByIdWithContentUntrackedAsync(id, cancellationToken) is { } article)
                loaded.Add(article);
        }

        var ordered = TreeOrder(loaded);
        var schools = await _schools.GetDirectoryAsync(cancellationToken);
        var schoolSlugs = schools.ToDictionary(s => s.Id, s => s.Slug);
        var originals = OriginalKeys(ordered);

        var sources = new Dictionary<int, ExportSourceDto>();
        var articles = new List<ExportArticleDto>(ordered.Count);
        foreach (var article in ordered)
        {
            var paragraphs = article.Paragraphs.OrderBy(p => p.Order).Select(p => new ExportParagraphDto(
                p.Order,
                p.Opinions.OrderBy(o => o.Id).Select(o => new ExportOpinionDto(
                    o.Content,
                    o.IsDefault,
                    o.OpinionSchools.Select(link => schoolSlugs.GetValueOrDefault(link.SchoolId)).OfType<string>().ToList(),
                    o.Sources.OrderBy(c => c.Order).Select(c =>
                    {
                        sources.TryAdd(c.SourceId, new ExportSourceDto(c.SourceId, c.Source.Kind, c.Source.Title, c.Source.Author, c.Source.Details, c.Source.Url));
                        return new ExportCitationDto(c.SourceId, c.Locator);
                    }).ToList())).ToList())).ToList();

            var fields = article.InfoboxFields.OrderBy(f => f.Order)
                .Select(f => new ArticleInfoboxFieldCreateDto(f.Order, f.Key, f.Label, f.Value)).ToList();
            var infobox = article.InfoboxTitle is null && article.InfoboxSubtitle is null && fields.Count == 0
                ? null
                : new ArticleInfoboxCreateDto(article.InfoboxTitle, article.InfoboxSubtitle, fields);
            var seo = article.SeoTitle is null && article.SeoDescription is null && article.SocialImageUrl is null && !article.NoIndex
                ? null
                : new ArticleSeoDto(article.SeoTitle, article.SeoDescription, article.SocialImageUrl, article.NoIndex);

            articles.Add(new ExportArticleDto(
                article.Id,
                article.Locale,
                article.Slug,
                article.Title,
                article.ParentArticleId is int parentId && parents.ContainsKey(parentId) ? parentId : null,
                article.Order,
                article.TranslationGroupId.ToString(),
                originals.TryGetValue(article.Id, out var originalKey) ? originalKey : null,
                article.Status,
                article.Summary,
                article.TagLinks.OrderBy(t => t.Order).Select(t => t.Tag.Name).ToList(),
                infobox,
                seo,
                paragraphs,
                article.RelatedLinks.OrderBy(l => l.Order).Select(l => l.RelatedArticleId).Where(parents.ContainsKey).ToList()));
        }

        var custom = schools.Where(s => !s.IsSystem)
            .Select(s => new ExportSchoolDto(s.Slug, s.Name, s.ShortName, s.ScholarName, s.ScholarYears, s.Description))
            .ToList();

        await AuditAsync(AuditAction.ContentExported, actorId, null, null, "json", articles.Count.ToString(System.Globalization.CultureInfo.InvariantCulture));
        return new ContentExportDto(FormatName, FormatVersion, _clock.GetUtcNow().UtcDateTime, custom, sources.Values.ToList(), articles);
    }

    /// <summary>
    /// One article as Markdown: YAML front matter (title, slug, locale, status, parent slug, summary, tags,
    /// SEO), then its blocks. A block of several opinions is written as one section per opinion, named by
    /// its schools; citations follow the opinion as a list. One-way: the import reads only JSON.
    /// </summary>
    /// <exception cref="NotFoundException">No such article outside the trash.</exception>
    public async Task<(string FileName, string Markdown)> ExportMarkdownAsync(int articleId, int? actorId, CancellationToken cancellationToken = default)
    {
        var article = await _articles.GetByIdWithContentUntrackedAsync(articleId, cancellationToken)
            ?? throw new NotFoundException(AppErrors.ArticleNotFound);
        var parent = article.ParentArticleId is int parentId ? await _articles.GetByIdAsync(parentId) : null;
        var schools = (await _schools.GetDirectoryAsync(cancellationToken)).ToDictionary(s => s.Id, s => s.Name);

        var md = new StringBuilder();
        md.Append("---\n");
        FrontMatter(md, "title", article.Title);
        FrontMatter(md, "slug", article.Slug);
        FrontMatter(md, "locale", article.Locale);
        FrontMatter(md, "status", article.Status.ToString());
        FrontMatter(md, "parent", parent?.Slug);
        FrontMatter(md, "summary", article.Summary);
        var tags = article.TagLinks.OrderBy(t => t.Order).Select(t => t.Tag.Name).ToList();
        if (tags.Count > 0)
        {
            md.Append("tags:\n");
            foreach (var tag in tags) md.Append("  - ").Append(Yaml(tag)).Append('\n');
        }

        FrontMatter(md, "seoTitle", article.SeoTitle);
        FrontMatter(md, "seoDescription", article.SeoDescription);
        FrontMatter(md, "socialImageUrl", article.SocialImageUrl);
        if (article.NoIndex) md.Append("noIndex: true\n");
        FrontMatter(md, "updatedAt", article.UpdatedAt.ToString("yyyy-MM-ddTHH:mm:ssZ"));
        md.Append("---\n\n# ").Append(article.Title).Append('\n');

        foreach (var paragraph in article.Paragraphs.OrderBy(p => p.Order))
        {
            var opinions = paragraph.Opinions.OrderByDescending(o => o.IsDefault).ThenBy(o => o.Id).ToList();
            foreach (var opinion in opinions)
            {
                md.Append('\n');
                if (opinions.Count > 1)
                {
                    var names = opinion.OpinionSchools.Select(link => schools.GetValueOrDefault(link.SchoolId)).OfType<string>().ToList();
                    md.Append("### Мнение: ").Append(names.Count > 0 ? string.Join(", ", names) : "без школы");
                    if (opinion.IsDefault) md.Append(" (по умолчанию)");
                    md.Append("\n\n");
                }

                md.Append(opinion.Content.TrimEnd()).Append('\n');
                var citations = opinion.Sources.OrderBy(c => c.Order).ToList();
                if (citations.Count > 0)
                {
                    md.Append("\nИсточники:\n\n");
                    foreach (var citation in citations)
                    {
                        md.Append("- ").Append(citation.Source.Title);
                        if (!string.IsNullOrEmpty(citation.Source.Author)) md.Append(" — ").Append(citation.Source.Author);
                        if (!string.IsNullOrEmpty(citation.Locator)) md.Append(", ").Append(citation.Locator);
                        md.Append('\n');
                    }
                }
            }
        }

        await AuditAsync(AuditAction.ContentExported, actorId, article.Id, article.Title, "markdown", article.Slug);
        return ($"{article.Locale}-{article.Slug}.md", md.ToString());
    }

    // ── Import ──────────────────────────────────────────────────────────────

    /// <summary>
    /// Checks the file and, unless <see cref="ContentImportRequestDto.DryRun"/>, imports it: scholar opinions
    /// by slug (an existing one is reused), sources (an existing entry of the same kind, title and author is
    /// reused), then the articles, parents and originals first. An article that fails is reported and the
    /// rest go on; its children and translations fail with <c>content_import_parent_missing</c>.
    /// The import itself is one audit entry; a dry run writes nothing.
    /// </summary>
    /// <exception cref="ValidationException">content_import_format_invalid, content_import_too_large, content_import_reference_invalid.</exception>
    public async Task<ContentImportResultDto> ImportAsync(ContentImportRequestDto request, int? actorId, CancellationToken cancellationToken = default)
    {
        var file = request.Content ?? throw new ValidationException(AppErrors.ContentImportFormatInvalid);
        var plan = Validate(file);
        var mode = request.Mode;

        // Scholar opinions: by slug.
        var schoolIds = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var school in await _schools.GetDirectoryAsync(cancellationToken))
            schoolIds[school.Slug] = school.Id;
        int schoolsCreated = 0, schoolsReused = 0;
        foreach (var school in plan.Schools)
        {
            if (schoolIds.ContainsKey(school.Slug))
            {
                schoolsReused++;
                continue;
            }

            schoolsCreated++;
            if (!request.DryRun)
            {
                var createdSchool = await _schoolService.CreateCustomSchoolAsync(new SchoolCreateDto(
                    school.Slug, school.Name, school.ShortName, null, school.ScholarName, school.ScholarYears, school.Description), cancellationToken);
                schoolIds[createdSchool.Slug] = createdSchool.Id;
            }
            else
            {
                schoolIds[school.Slug] = 0;
            }
        }

        var unknownSchool = plan.Articles
            .SelectMany(a => a.Paragraphs ?? [])
            .SelectMany(p => p.Opinions ?? [])
            .SelectMany(o => o.SchoolSlugs ?? [])
            .FirstOrDefault(slug => !schoolIds.ContainsKey(slug));
        if (unknownSchool is not null)
            throw new ValidationException(AppErrors.ContentImportReferenceInvalid($"school {unknownSchool}"));

        // Sources: an equal entry of the directory is reused.
        var sourceIds = new Dictionary<int, int>();
        int sourcesCreated = 0, sourcesReused = 0;
        foreach (var source in plan.Sources)
        {
            var title = source.Title?.Trim() ?? string.Empty;
            var author = string.IsNullOrWhiteSpace(source.Author) ? null : source.Author.Trim();
            if (await _sources.FindDuplicateAsync(source.Kind, title, author, null, cancellationToken) is { } existing)
            {
                sourceIds[source.Key] = existing.Id;
                sourcesReused++;
                continue;
            }

            sourcesCreated++;
            sourceIds[source.Key] = request.DryRun
                ? 0
                : (await _sourceService.CreateAsync(new SourceWriteDto(source.Kind, title, author, source.Details, source.Url), cancellationToken)).Id;
        }

        // Articles: parents and originals first.
        var conflicts = new List<ContentImportConflictDto>();
        var failures = new List<ContentImportFailureDto>();
        var ids = new Dictionary<int, int>();
        var forwardLinks = new List<(int ArticleId, ExportArticleDto Article)>();
        int created = 0, skipped = 0, relatedLinks = 0;
        var nextDryRunId = -1;

        foreach (var article in plan.Articles)
        {
            int? parentId = null;
            int? translationOfId = null;
            if (article.ParentKey is int parentKey)
            {
                if (!ids.TryGetValue(parentKey, out var mappedParent))
                {
                    failures.Add(new ContentImportFailureDto(article.Key, article.Title, AppErrors.ContentImportParentMissing.Code));
                    continue;
                }

                parentId = mappedParent;
            }

            if (article.TranslatedFromKey is int originalKey)
            {
                if (!ids.TryGetValue(originalKey, out var mappedOriginal))
                {
                    failures.Add(new ContentImportFailureDto(article.Key, article.Title, AppErrors.ContentImportParentMissing.Code));
                    continue;
                }

                translationOfId = mappedOriginal;
            }

            var locale = Locales.Normalize(article.Locale) ?? article.Locale;
            var slug = article.Slug?.Trim().ToLowerInvariant() ?? string.Empty;
            string? requestedSlug = slug;
            if (!ArticleSlugRules.IsValid(slug) || ArticleSlugRules.IsReserved(slug))
            {
                conflicts.Add(new ContentImportConflictDto(article.Key, locale, slug, article.Title, "slug_changed", null));
                requestedSlug = null;
            }
            else if (await _articles.FindIdBySlugAsync(locale, slug, cancellationToken) is int existingId)
            {
                conflicts.Add(new ContentImportConflictDto(article.Key, locale, slug, article.Title, "slug_taken", existingId));
                if (mode == ContentImportConflictMode.Skip)
                {
                    ids[article.Key] = existingId;
                    skipped++;
                    continue;
                }

                requestedSlug = null;
            }
            else if (await _articles.IsSlugTakenAsync(locale, slug, null, cancellationToken))
            {
                // An old slug of another article: it keeps redirecting there.
                conflicts.Add(new ContentImportConflictDto(article.Key, locale, slug, article.Title, "slug_changed", null));
                requestedSlug = null;
            }

            var related = (article.RelatedKeys ?? []).Distinct().Where(key => key != article.Key).ToList();
            if (request.DryRun)
            {
                ids[article.Key] = nextDryRunId--;
                created++;
                relatedLinks += related.Count;
                continue;
            }

            var backward = related.Where(ids.ContainsKey).Select(key => ids[key]).Distinct().ToList();
            try
            {
                var dto = new ArticleContentCreateDto(
                    article.Title,
                    parentId,
                    (article.Paragraphs ?? []).Select(p => new ParagraphCreateDto
                    {
                        Order = p.Order,
                        Opinions = (p.Opinions ?? []).Select(o => new OpinionCreateDto(
                            o.Content ?? string.Empty,
                            o.IsDefault,
                            (o.SchoolSlugs ?? []).Select(s => schoolIds[s]).Distinct().ToList(),
                            (o.Sources ?? []).Select(c => new OpinionSourceDto(sourceIds[c.SourceKey], c.Locator)).ToList())).ToList(),
                    }).ToList(),
                    article.Infobox,
                    article.Summary,
                    article.Tags ?? [],
                    backward.Select((id, index) => new ArticleRelatedLinkCreateDto(id, index + 1)).ToList(),
                    Slug: requestedSlug,
                    EditComment: ImportComment,
                    Locale: locale,
                    Seo: article.Seo,
                    TranslationOfId: translationOfId);
                var saved = await _content.CreateArticleWithContentAsync(dto, actorId, viewer: null);
                ids[article.Key] = saved.Id;
                created++;
                relatedLinks += backward.Count;
                if (backward.Count < related.Count) forwardLinks.Add((saved.Id, article));
            }
            catch (AppException error)
            {
                failures.Add(new ContentImportFailureDto(article.Key, article.Title, error.Error.Code));
            }
        }

        // Links to articles imported later: one more save of the article, as a second revision.
        foreach (var (articleId, article) in forwardLinks)
        {
            var targets = (article.RelatedKeys ?? []).Distinct().Where(key => key != article.Key && ids.ContainsKey(key))
                .Select(key => ids[key]).Distinct().ToList();
            var current = await _content.GetContentByArticleIdAsync(articleId, new ArticleViewer(actorId, EditsAnyArticle: true, ReviewsArticles: true));
            var links = targets.Select((id, index) => new ArticleRelatedLinkDto(0, id, string.Empty, index + 1)).ToList();
            var (success, _) = await _content.UpdateContentAsync(articleId, current with
            {
                RelatedLinks = links,
                EditComment = ImportComment + ": связанные статьи",
                ExpectedVersion = null,
            }, actorId);
            if (success) relatedLinks += targets.Count - (current.RelatedLinks?.Count ?? 0);
        }

        if (!request.DryRun)
        {
            await AuditAsync(AuditAction.ContentImported, actorId, null, null,
                mode == ContentImportConflictMode.Skip ? "skip" : "copy",
                $"{created}/{failures.Count}");
        }

        return new ContentImportResultDto(
            request.DryRun, mode, plan.Articles.Count, created, skipped, failures.Count,
            schoolsCreated, schoolsReused, sourcesCreated, sourcesReused, relatedLinks, conflicts, failures);
    }

    private sealed record ImportPlan(List<ExportSchoolDto> Schools, List<ExportSourceDto> Sources, List<ExportArticleDto> Articles);

    /// <summary>The file's format, its size limits and its internal references; the articles put in an order that can be created.</summary>
    private static ImportPlan Validate(ContentExportDto file)
    {
        if (file.Format != FormatName || file.Version != FormatVersion)
            throw new ValidationException(AppErrors.ContentImportFormatInvalid);

        var schools = file.Schools ?? [];
        var sources = file.Sources ?? [];
        var articles = file.Articles ?? [];
        if (articles.Count > MaxArticles) throw new ValidationException(AppErrors.ContentImportTooLarge(MaxArticles));
        if (sources.Count > MaxSources) throw new ValidationException(AppErrors.ContentImportTooLarge(MaxSources));
        if (schools.Count > MaxSchools) throw new ValidationException(AppErrors.ContentImportTooLarge(MaxSchools));

        if (schools.Any(s => string.IsNullOrWhiteSpace(s.Slug)))
            throw new ValidationException(AppErrors.ContentImportReferenceInvalid("school without slug"));
        if (schools.GroupBy(s => s.Slug.Trim(), StringComparer.OrdinalIgnoreCase).FirstOrDefault(g => g.Count() > 1) is { } schoolTwice)
            throw new ValidationException(AppErrors.ContentImportReferenceInvalid($"school {schoolTwice.Key}"));
        schools = schools.Select(s => s with { Slug = s.Slug.Trim().ToLowerInvariant() }).ToList();

        if (sources.GroupBy(s => s.Key).FirstOrDefault(g => g.Count() > 1) is { } sourceTwice)
            throw new ValidationException(AppErrors.ContentImportReferenceInvalid($"source {sourceTwice.Key}"));
        var sourceKeys = sources.Select(s => s.Key).ToHashSet();

        if (articles.GroupBy(a => a.Key).FirstOrDefault(g => g.Count() > 1) is { } articleTwice)
            throw new ValidationException(AppErrors.ContentImportReferenceInvalid($"article {articleTwice.Key}"));
        var byKey = articles.ToDictionary(a => a.Key);
        foreach (var article in articles)
        {
            if (article.ParentKey is int parent && !byKey.ContainsKey(parent))
                throw new ValidationException(AppErrors.ContentImportReferenceInvalid($"article {parent}"));
            if (article.TranslatedFromKey is int original && (!byKey.ContainsKey(original) || original == article.Key))
                throw new ValidationException(AppErrors.ContentImportReferenceInvalid($"article {original}"));
            var citation = (article.Paragraphs ?? []).SelectMany(p => p.Opinions ?? []).SelectMany(o => o.Sources ?? [])
                .FirstOrDefault(c => !sourceKeys.Contains(c.SourceKey));
            if (citation is not null)
                throw new ValidationException(AppErrors.ContentImportReferenceInvalid($"source {citation.SourceKey}"));
        }

        // An order in which every parent and every original comes before the articles that need it;
        // otherwise the file's order (the export's: parents first, siblings in order).
        var ordered = new List<ExportArticleDto>(articles.Count);
        var placed = new HashSet<int>();
        var pending = articles.ToList();
        while (pending.Count > 0)
        {
            var ready = pending.Where(a =>
                (a.ParentKey is not int p || placed.Contains(p)) && (a.TranslatedFromKey is not int o || placed.Contains(o))).ToList();
            if (ready.Count == 0)
                throw new ValidationException(AppErrors.ContentImportReferenceInvalid($"article {pending[0].Key}"));
            foreach (var article in ready)
            {
                ordered.Add(article);
                placed.Add(article.Key);
            }

            pending = pending.Where(a => !placed.Contains(a.Key)).ToList();
        }

        return new ImportPlan(schools, sources, ordered);
    }

    // ── Helpers ─────────────────────────────────────────────────────────────

    /// <summary>Parents before children, siblings by their order.</summary>
    private static List<Article> TreeOrder(List<Article> articles)
    {
        var ids = articles.Select(a => a.Id).ToHashSet();
        var children = articles.ToLookup(a => a.ParentArticleId is int p && ids.Contains(p) ? p : (int?)null);
        var result = new List<Article>(articles.Count);
        var stack = new Stack<Article>(children[null].OrderByDescending(a => a.Order).ThenByDescending(a => a.Id));
        while (stack.Count > 0)
        {
            var article = stack.Pop();
            result.Add(article);
            foreach (var child in children[article.Id].OrderByDescending(a => a.Order).ThenByDescending(a => a.Id))
                stack.Push(child);
        }

        return result;
    }

    /// <summary>
    /// For each translation, the key of the article it was translated from: the recorded source when it is
    /// in the group, else the group's oldest article. The oldest article of a group has none.
    /// </summary>
    private static Dictionary<int, int> OriginalKeys(List<Article> articles)
    {
        var result = new Dictionary<int, int>();
        foreach (var group in articles.GroupBy(a => a.TranslationGroupId))
        {
            var members = group.OrderBy(a => a.Id).ToList();
            var root = members[0];
            var inGroup = members.Select(a => a.Id).ToHashSet();
            foreach (var article in members.Skip(1))
            {
                var original = article.TranslatedFromId is int from && inGroup.Contains(from) && from != article.Id ? from : root.Id;
                result[article.Id] = original;
            }

            // A recorded source may itself point further along; break any loop at the root.
            foreach (var article in members.Skip(1))
            {
                var seen = new HashSet<int> { article.Id };
                var current = result[article.Id];
                while (result.TryGetValue(current, out var next))
                {
                    if (!seen.Add(current))
                    {
                        result[article.Id] = root.Id;
                        break;
                    }

                    current = next;
                }
            }
        }

        return result;
    }

    private async Task AuditAsync(AuditAction action, int? actorId, int? articleId, string? articleTitle, string from, string to)
    {
        var entry = DirectoryAudit.Entry(action, actorId, _clock.GetUtcNow().UtcDateTime, from, to);
        entry.ArticleId = articleId;
        entry.ArticleTitle = articleTitle;
        _auditLog.Add(entry);
        await _auditLog.SaveChangesAsync();
    }

    private static void FrontMatter(StringBuilder md, string key, string? value)
    {
        if (!string.IsNullOrEmpty(value)) md.Append(key).Append(": ").Append(Yaml(value)).Append('\n');
    }

    /// <summary>A YAML double-quoted scalar: always quoted, so no value can start another key.</summary>
    private static string Yaml(string value)
    {
        var escaped = new StringBuilder(value.Length + 2).Append('"');
        foreach (var ch in value)
        {
            escaped.Append(ch switch
            {
                '"' => "\\\"",
                '\\' => "\\\\",
                '\n' => "\\n",
                '\r' => "\\r",
                '\t' => "\\t",
                _ when char.IsControl(ch) => $"\\u{(int)ch:x4}",
                _ => ch.ToString(),
            });
        }

        return escaped.Append('"').ToString();
    }
}
