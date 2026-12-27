using Microsoft.EntityFrameworkCore;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;
using Mktba.Infrastructure.UnitOfWork;

namespace Mktba.Application.Services
{
    public class ArticleContentService
    {
        /// <summary>The longest title: every page of the site shows it in the tree, the lists and the head.</summary>
        public const int TitleMaxLength = 300;

        private readonly ArticleRepository _articleRepo;
        private readonly ParagraphRepository _paragraphRepo;
        private readonly IUnitOfWork _uow;
        private readonly ArticleSlugAssigner _slugs;
        private readonly ArticleTagAssigner _tags;
        private readonly ArticleDraftRepository _drafts;
        private readonly TimeProvider _clock;
        private readonly Notifications.NotificationService? _notifications;

        /// <param name="notifications">Sends the re-review requests of a substantial edit (V-09, #125); null sends none.</param>
        public ArticleContentService(
            ArticleRepository articleRepo,
            ParagraphRepository paragraphRepo,
            IUnitOfWork uow,
            TagRepository tagRepo,
            ArticleDraftRepository drafts,
            TimeProvider clock,
            Notifications.NotificationService? notifications = null)
        {
            _notifications = notifications;
            _drafts = drafts;
            _clock = clock;
            _articleRepo = articleRepo;
            _paragraphRepo = paragraphRepo;
            _uow = uow;
            _slugs = new ArticleSlugAssigner(articleRepo);
            _tags = new ArticleTagAssigner(tagRepo);
        }

        /// <summary>
        /// The article with its content. An article <paramref name="viewer"/> may not see
        /// (<see cref="ArticleViewer.CanSee(Article)"/>) counts as missing. Related links to
        /// non-Published articles are shown only to those who may edit the article, so a save from
        /// the editor keeps them.
        /// </summary>
        /// <exception cref="GoneException"><c>article_gone</c>: not visible, and Archived after it had been published.</exception>
        /// <exception cref="NotFoundException">No such article, or it is not visible.</exception>
        /// <param name="edit">
        /// The editor's read (A-04b, #253): for a viewer who may edit a Published article with an edit
        /// waiting for review, the content is that newest revision with <see cref="ArticleContentDto.PendingEdit"/>;
        /// everyone else, and every other article, gets the working copy — what readers are served.
        /// </param>
        public async Task<ArticleContentDto> GetContentByArticleIdAsync(int articleId, ArticleViewer viewer, bool edit = false)
        {
            var content = await GetPublishedContentAsync(articleId, viewer);
            if (!edit || !viewer.CanEdit(await _articleRepo.GetByIdWithCoAuthorsAsync(articleId) ?? throw new NotFoundException(AppErrors.ArticleNotFound)))
            {
                return content;
            }

            var pending = await _articleRepo.GetPendingEditAsync(articleId);
            if (pending is null)
            {
                return content;
            }

            var revision = await _articleRepo.GetRevisionAsync(articleId, pending.LatestRevisionNumber)
                ?? throw new NotFoundException(AppErrors.RevisionNotFound(pending.LatestRevisionNumber));
            var snapshot = ArticleSnapshots.Deserialize(revision.Snapshot);
            var newest = ArticleSnapshots.ToUpdate(articleId, snapshot, null, await _articleRepo.GetParagraphIdsAsync(articleId));
            var sources = snapshot.Paragraphs
                .SelectMany(p => p.Opinions)
                .SelectMany(o => o.Sources ?? [])
                .DistinctBy(s => s.SourceId)
                .Select(s => new SourceDto(s.SourceId, s.Kind, s.Title, s.Author, s.Details, s.Url))
                .ToList();
            return content with
            {
                Title = newest.Title,
                Paragraphs = newest.Paragraphs,
                Infobox = newest.Infobox,
                Summary = newest.Summary,
                Tags = newest.Tags,
                RelatedLinks = newest.RelatedLinks,
                Slug = newest.Slug,
                Seo = newest.Seo ?? content.Seo,
                Sources = sources,
                PendingEdit = new ArticlePendingEditDto(
                    pending.LatestRevisionNumber,
                    pending.PublishedRevisionNumber,
                    pending.ReturnedAt,
                    pending.ReturnedByDisplayName,
                    pending.ReturnComment),
            };
        }

        private async Task<ArticleContentDto> GetPublishedContentAsync(int articleId, ArticleViewer viewer)
        {
            var article = await _articleRepo.GetByIdWithContentAsync(articleId);
            if (article is null)
            {
                throw new NotFoundException(AppErrors.ArticleNotFound);
            }

            if (!viewer.CanSee(article))
            {
                throw article.Status == ArticleStatus.Archived && article.PublishedAt is not null
                    ? new GoneException(AppErrors.ArticleGone)
                    : new NotFoundException(AppErrors.ArticleNotFound);
            }

            var authors = (await _articleRepo.ListNamedCreditsAsync(article.Id))
                .Select(credit => new ArticleAuthorDto(credit.DisplayName, credit.HasPublicPage ? credit.Slug : null))
                .ToList();
            var content = BuildArticleContentDto(article, includeUnpublishedLinks: viewer.CanEdit(article)) with
            {
                Authors = authors,
                // Revision 1 is the creation, so it is not an edit (R-25, #373).
                EditCount = Math.Max(0, await _articleRepo.GetServedRevisionNumberAsync(article.Id) - 1),
            };
            content = await WithInternalLinksAsync(content, article);
            return await WithTranslationsAsync(content, article, viewer);
        }

        private const int MentionedInLimit = 20;
        private const int SuggestedLinksLimit = 5;

        /// <summary>
        /// Adds «упоминается в» and, when the editor linked no related article, the suggested ones
        /// (O-11, #155). A <c>/{slug}</c> link in the text opens the default locale's page, so only an
        /// article of that locale can be mentioned.
        /// </summary>
        private async Task<ArticleContentDto> WithInternalLinksAsync(ArticleContentDto content, Article article)
        {
            var mentionedIn = article.Locale == Locales.Default
                ? await _articleRepo.ListMentioningAsync(article.Id, article.Slug, article.Locale, MentionedInLimit)
                : [];
            var suggested = content.RelatedLinks is null
                ? await _articleRepo.ListSuggestedAsync(
                    article.Id,
                    article.Locale,
                    article.TagLinks.Select(link => link.TagId).ToList(),
                    article.ParentArticleId,
                    SuggestedLinksLimit)
                : [];
            return content with
            {
                MentionedIn = ToCards(mentionedIn),
                SuggestedLinks = ToCards(suggested),
            };
        }

        private static List<ArticleLinkCardDto>? ToCards(List<ArticleLinkCardRow> rows)
            => rows.Count == 0 ? null : rows.Select(row => new ArticleLinkCardDto(row.Id, row.Title, row.Slug)).ToList();

        /// <summary>
        /// Adds the article's other language versions the viewer may see and, for those who may edit
        /// a translation, its source and whether the source has changed since (I-06, #110).
        /// </summary>
        private async Task<ArticleContentDto> WithTranslationsAsync(ArticleContentDto content, Article article, ArticleViewer viewer)
        {
            var group = await _articleRepo.ListTranslationGroupAsync(article.TranslationGroupId);
            bool Visible(ArticleTranslationRow row) => viewer.CanSee(row.Status, row.AuthorId, row.CoAuthorIds);

            var translations = group
                .Where(row => row.Id != article.Id && Visible(row))
                .Select(row => new ArticleTranslationDto(row.Id, row.Locale, row.Slug, row.Title, row.Status, row.NoIndex))
                .ToList();

            ArticleTranslationSourceDto? source = null;
            if (viewer.CanEdit(article)
                && article.TranslatedFromId is int sourceId
                && group.FirstOrDefault(row => row.Id == sourceId) is { } sourceRow
                && Visible(sourceRow))
            {
                var revision = article.TranslatedFromRevision ?? 0;
                source = new ArticleTranslationSourceDto(
                    sourceRow.Id, sourceRow.Locale, sourceRow.Slug, sourceRow.Title,
                    revision, sourceRow.LatestRevision, IsOutdated: sourceRow.LatestRevision > revision);
            }

            return content with { Translations = translations, TranslatedFrom = source, TranslatedFromRevision = source?.Revision };
        }

        /// <summary>
        /// The source a new translation joins (I-06, #110): checks that <paramref name="viewer"/> may
        /// see it and that its group has no version in <paramref name="locale"/> yet.
        /// </summary>
        private async Task<(Guid GroupId, int Revision)> ResolveTranslationSourceAsync(int sourceId, string locale, ArticleViewer? viewer)
        {
            var access = await _articleRepo.GetAccessRowAsync(sourceId);
            var source = access is null ? null : await _articleRepo.GetByIdAsync(sourceId);
            if (access is null || source is null
                || (viewer is not null && !viewer.CanSee(access.Status, access.AuthorId, access.CoAuthorIds)))
            {
                throw new ValidationException(AppErrors.ArticleTranslationSourceNotFound(sourceId));
            }

            var group = await _articleRepo.ListTranslationGroupAsync(source.TranslationGroupId);
            if (group.Any(row => row.Locale == locale))
            {
                throw new ValidationException(AppErrors.ArticleTranslationExists(locale));
            }

            return (source.TranslationGroupId, group.Single(row => row.Id == sourceId).LatestRevision);
        }

        /// <summary>
        /// Looks an article up by slug within one locale, ignoring case. A current slug returns the
        /// content; an old slug returns the current one to redirect to.
        /// </summary>
        /// <param name="requestedLocale">The article's locale; null or blank means <see cref="Locales.Default"/>.</param>
        /// <exception cref="ValidationException"><c>locale_unsupported</c>.</exception>
        /// <exception cref="GoneException">
        /// <c>article_gone</c>: the slug belonged to an article that was deleted or archived after it had
        /// been published, and no article has taken it since.
        /// </exception>
        /// <exception cref="NotFoundException">No visible article in the locale has or had this slug.</exception>
        public async Task<ArticleSlugLookup> GetContentBySlugAsync(string requestedSlug, ArticleViewer viewer, string? requestedLocale = null)
        {
            var locale = Locales.Normalize(requestedLocale)
                ?? throw new ValidationException(AppErrors.LocaleUnsupported(requestedLocale!));
            var slug = requestedSlug.Trim().ToLowerInvariant();
            var articleId = await _articleRepo.FindIdBySlugAsync(locale, slug);
            if (articleId is not null)
            {
                return new ArticleSlugLookup(await GetContentByArticleIdAsync(articleId.Value, viewer), null);
            }

            var currentSlug = await _articleRepo.FindRedirectTargetSlugAsync(locale, slug, viewer);
            if (currentSlug is not null)
            {
                return new ArticleSlugLookup(null, currentSlug);
            }

            throw await _articleRepo.IsSlugGoneAsync(locale, slug)
                ? new GoneException(AppErrors.ArticleGone)
                : new NotFoundException(AppErrors.ArticleNotFound);
        }

        /// <param name="authorId">The creating user, recorded as the article's author.</param>
        /// <param name="viewer">The creating user as a reader, for <c>translationOfId</c>: the source must be visible to them; null skips the check.</param>
        public async Task<ArticleContentDto> CreateArticleWithContentAsync(ArticleContentCreateDto dto, int? authorId, ArticleViewer? viewer = null)
        {
            if (string.IsNullOrWhiteSpace(dto.Title))
            {
                throw new ValidationException(AppErrors.ArticleTitleRequired);
            }

            if (dto.Title.Length > TitleMaxLength)
            {
                throw new ValidationException(AppErrors.ArticleTitleTooLong(TitleMaxLength));
            }

            var incomingParagraphs = dto.Paragraphs ?? new List<ParagraphCreateDto>();
            var (valid, orderError) = ValidateOrder(incomingParagraphs);
            if (!valid)
            {
                throw new ValidationException(orderError!);
            }

            var schoolsError = CheckPlainParagraphSchools(incomingParagraphs.Select(p => p.Opinions.Select(o => o.SchoolIds).ToList()));
            if (schoolsError is not null)
            {
                throw new ValidationException(schoolsError);
            }

            if (await OpinionCitations.CheckAsync(incomingParagraphs.SelectMany(p => p.Opinions).Select(o => o.Sources), _paragraphRepo) is { } sourcesError)
            {
                throw new ValidationException(sourcesError);
            }

            var normalizedInfobox = NormalizeInfobox(dto.Infobox);
            var (infoboxValid, infoboxError) = ValidateInfobox(normalizedInfobox);
            if (!infoboxValid)
            {
                throw new ValidationException(infoboxError!);
            }

            if (CheckEditComment(dto.EditComment) is { } commentError)
            {
                throw new ValidationException(commentError);
            }

            var seo = ArticleSeo.Normalize(dto.Seo);
            if (ArticleSeo.Check(seo) is { } seoError)
            {
                throw new ValidationException(seoError);
            }

            var locale = Locales.Normalize(dto.Locale)
                ?? throw new ValidationException(AppErrors.LocaleUnsupported(dto.Locale!));
            var tagNames = TagRules.NormalizeList(dto.Tags);
            (Guid GroupId, int Revision)? translation = dto.TranslationOfId is int sourceId
                ? await ResolveTranslationSourceAsync(sourceId, locale, viewer)
                : null;
            var slug = await _slugs.ChooseAsync(dto.Slug, dto.Title, locale, articleId: null);
            if (dto.ParentArticleId is int parentId && !await _articleRepo.ExistsAsync(parentId))
            {
                throw new ValidationException(AppErrors.ArticleParentNotFound(parentId));
            }

            try
            {
                await _uow.BeginTransactionAsync();

                var article = new Article
                {
                    Title = dto.Title,
                    Slug = slug,
                    Locale = locale,
                    TranslationGroupId = translation?.GroupId ?? Guid.NewGuid(),
                    TranslatedFromId = translation is null ? null : dto.TranslationOfId,
                    TranslatedFromRevision = translation?.Revision,
                    ParentArticleId = dto.ParentArticleId,
                    Order = await _articleRepo.GetNextSiblingOrderAsync(dto.ParentArticleId),
                    InfoboxTitle = normalizedInfobox?.Title,
                    InfoboxSubtitle = normalizedInfobox?.Subtitle,
                    Summary = NormalizeOptionalText(dto.Summary),
                };
                await _tags.ApplyAsync(article, tagNames);
                ArticleSeo.Apply(article, seo);
                ArticleTimestamps.StampCreated(article, authorId, _clock);
                ArticleLinkIndex.Apply(article, incomingParagraphs.SelectMany(p => p.Opinions).Select(o => o.Content));

                await _articleRepo.AddAsync(article);
                await _uow.SaveChangesAsync();

                foreach (var incoming in incomingParagraphs)
                {
                    var paragraph = new Paragraph
                    {
                        ArticleId = article.Id,
                        Order = incoming.Order,
                    };

                    foreach (var opinionDto in incoming.Opinions)
                    {
                        var opinion = new Opinion
                        {
                            Content = opinionDto.Content,
                            IsDefault = opinionDto.IsDefault,
                        };

                        foreach (var schoolId in opinionDto.SchoolIds)
                        {
                            opinion.OpinionSchools.Add(new OpinionSchool { SchoolId = schoolId });
                        }

                        OpinionCitations.AddTo(opinion, opinionDto.Sources);
                        paragraph.Opinions.Add(opinion);
                    }

                    await _paragraphRepo.AddAsync(paragraph);
                }

                foreach (var incomingField in normalizedInfobox?.Fields ?? Enumerable.Empty<ArticleInfoboxFieldCreateDto>())
                {
                    article.InfoboxFields.Add(new ArticleInfoboxField
                    {
                        ArticleId = article.Id,
                        Order = incomingField.Order,
                        Key = incomingField.Key,
                        Label = incomingField.Label,
                        Value = incomingField.Value,
                    });
                }

                var (relatedLinksValid, relatedLinksError) = await ValidateRelatedLinksAsync(dto.RelatedLinks, article.Id);
                if (!relatedLinksValid)
                {
                    throw new ValidationException(relatedLinksError!);
                }

                foreach (var link in dto.RelatedLinks ?? Enumerable.Empty<ArticleRelatedLinkCreateDto>())
                {
                    article.RelatedLinks.Add(new ArticleRelatedLink
                    {
                        ArticleId = article.Id,
                        RelatedArticleId = link.RelatedArticleId,
                        Order = link.Order
                    });
                }

                await _uow.SaveChangesAsync();
                await WriteRevisionAsync(article.Id, authorId, dto.EditComment);
                await DropSavedDraftAsync(authorId, articleId: null);
                await _uow.CommitAsync();

                var createdArticle = await _articleRepo.GetByIdWithContentAsync(article.Id)
                    ?? throw new NotFoundException(AppErrors.ArticleNotFound);

                return BuildArticleContentDto(createdArticle, includeUnpublishedLinks: true);
            }
            catch
            {
                await _uow.RollbackAsync();
                throw;
            }
        }

        /// <summary>
        /// Saves the working copy and, in the same transaction, a new revision with
        /// <paramref name="authorId"/> and the DTO's edit comment.
        /// </summary>
        /// <param name="authorId">The saving user, recorded on the revision.</param>
        /// <param name="dropMissingSources">
        /// False (a save from the editor): a citation of a source that is not in the directory fails
        /// with <c>source_not_found</c>. True (restoring a revision): such citations are left out, so a
        /// source deleted since does not block the rollback.
        /// </param>
        /// <param name="canPublish">See <see cref="SaveContentAsync"/>.</param>
        public async Task<(bool Success, AppError? Error)> UpdateContentAsync(
            int articleId, ArticleContentDto dto, int? authorId, bool dropMissingSources = false, bool canPublish = true)
        {
            var (success, error, _) = await SaveContentAsync(articleId, dto, authorId, dropMissingSources, canPublish);
            return (success, error);
        }

        /// <summary>
        /// Saves the content as a new revision. <see cref="ArticleContentDto.ExpectedVersion"/>, when
        /// set, must be the article's current <see cref="Article.Version"/> (E-16, #146); a save also
        /// fails when another one, based on the same version, is written first.
        /// </summary>
        /// <param name="canPublish">
        /// Whether the saver's edits of a Published article go live at once (a reviewer's). When false
        /// and the article is Published, the save is an edit waiting for review (A-04b, #253): only the
        /// revision is written, readers keep the published content (the working copy) until a reviewer
        /// approves it through <see cref="ApplyRevisionAsync"/>.
        /// </param>
        /// <returns>On success, the article's new version.</returns>
        /// <exception cref="ConflictException">article_version_conflict: the article was saved since that version.</exception>
        public Task<(bool Success, AppError? Error, int Version)> SaveContentAsync(
            int articleId, ArticleContentDto dto, int? authorId, bool dropMissingSources = false, bool canPublish = true)
            => SaveCoreAsync(articleId, dto, authorId, dropMissingSources, canPublish ? SaveMode.Live : SaveMode.ReviewIfPublished, null);

        /// <summary>
        /// Brings the working copy — what readers are served — to revision <paramref name="number"/>
        /// without writing a revision (A-04b, #253: approving an edit of a Published article, or settling
        /// it when the article leaves Published). The snapshot is applied as a rollback would apply it:
        /// citations of sources deleted since are left out. <paramref name="inTransaction"/> runs on the
        /// tracked article after the content is flushed, in the same transaction, and its changes are saved
        /// with it; then the scholars whose marks the published text makes stale are asked to review again,
        /// compared with <paramref name="previousPublishedId"/>.
        /// </summary>
        /// <exception cref="NotFoundException">No such article or revision.</exception>
        /// <exception cref="ValidationException">The snapshot no longer fits, e.g. its slug now belongs to another article.</exception>
        public async Task ApplyRevisionAsync(
            int articleId, int number, Func<Article, Task> inTransaction, int? editorId = null, int? previousPublishedId = null)
        {
            var revision = await _articleRepo.GetRevisionAsync(articleId, number)
                ?? throw new NotFoundException(AppErrors.RevisionNotFound(number));
            var dto = ArticleSnapshots.ToUpdate(
                articleId, ArticleSnapshots.Deserialize(revision.Snapshot), null, await _articleRepo.GetParagraphIdsAsync(articleId));
            var (success, error, _) = await SaveCoreAsync(articleId, dto, editorId, dropMissingSources: true, SaveMode.Apply, async article =>
            {
                await inTransaction(article);
                await _uow.SaveChangesAsync();
                if (_notifications is not null && previousPublishedId is int previous)
                {
                    await _notifications.NotifyStaleReviewsAsync(articleId, revision.Id, editorId, CancellationToken.None, previous);
                    await _uow.SaveChangesAsync();
                }
            });
            if (!success)
            {
                throw new ValidationException(error!);
            }
        }

        /// <summary>How <see cref="SaveCoreAsync"/> writes.</summary>
        private enum SaveMode
        {
            /// <summary>The working copy and a new revision: what readers are served changes at once.</summary>
            Live,

            /// <summary>Like <see cref="Live"/>, except for a Published article: only a revision waiting for review.</summary>
            ReviewIfPublished,

            /// <summary>Only the working copy, from a revision already written; the version stays.</summary>
            Apply,
        }

        private async Task<(bool Success, AppError? Error, int Version)> SaveCoreAsync(
            int articleId, ArticleContentDto dto, int? authorId, bool dropMissingSources, SaveMode mode, Func<Article, Task>? inTransaction)
        {
            if (!await ValidateArticleExistsAsync(articleId, dto.Id))
                return (false, articleId != dto.Id ? AppErrors.ArticleIdMismatch : AppErrors.ArticleNotFound, 0);

            // The tree's rename is a content save too (#188), so a blank title is refused here as on create.
            if (string.IsNullOrWhiteSpace(dto.Title)) return (false, AppErrors.ArticleTitleRequired, 0);
            if (dto.Title.Length > TitleMaxLength) return (false, AppErrors.ArticleTitleTooLong(TitleMaxLength), 0);

            if (CheckEditComment(dto.EditComment) is { } commentError) return (false, commentError, 0);

            var seo = ArticleSeo.Normalize(dto.Seo);
            if (ArticleSeo.Check(seo) is { } seoError) return (false, seoError, 0);

            var incomingParagraphs = dto.Paragraphs ?? new List<ParagraphDto>();
            var (valid, orderError) = ValidateOrderDto(incomingParagraphs);
            if (!valid) return (false, orderError, 0);

            var schoolsError = CheckPlainParagraphSchools(incomingParagraphs.Select(p => p.Opinions.Select(o => o.SchoolIds).ToList()));
            if (schoolsError is not null) return (false, schoolsError, 0);

            if (dropMissingSources)
            {
                await DropMissingSourcesAsync(incomingParagraphs);
            }

            var sourcesError = await OpinionCitations.CheckAsync(
                incomingParagraphs.SelectMany(p => p.Opinions).Select(o => o.Sources), _paragraphRepo);
            if (sourcesError is not null) return (false, sourcesError, 0);

            var normalizedInfobox = NormalizeInfobox(dto.Infobox is null
                ? null
                : new ArticleInfoboxCreateDto(
                    dto.Infobox.Title,
                    dto.Infobox.Subtitle,
                    dto.Infobox.Fields.Select(f => new ArticleInfoboxFieldCreateDto(f.Order, f.Key, f.Label, f.Value)).ToList()));
            var (infoboxValid, infoboxError) = ValidateInfobox(normalizedInfobox);
            if (!infoboxValid) return (false, infoboxError, 0);

            var existingParagraphs = (await _paragraphRepo.GetParagraphsByArticleAsync(articleId)).ToList();
            var existingIdsSet = existingParagraphs.Select(p => p.Id).ToHashSet();
            if (!ValidateIncomingIds(incomingParagraphs, existingIdsSet))
                return (false, AppErrors.ArticleParagraphForeign, 0);

            var incomingRelatedLinks = dto.RelatedLinks?
                .Select(l => new ArticleRelatedLinkCreateDto(l.RelatedArticleId, l.Order))
                .ToList();
            var (relatedLinksValid, relatedLinksError) = await ValidateRelatedLinksAsync(incomingRelatedLinks, articleId);
            if (!relatedLinksValid) return (false, relatedLinksError, 0);

            var article = await _articleRepo.GetByIdWithContentAsync(articleId);
            if (article is null)
            {
                return (false, AppErrors.ArticleNotFound, 0);
            }

            if (dto.ExpectedVersion is int expected && expected != article.Version)
            {
                throw new ConflictException(AppErrors.ArticleVersionConflict);
            }

            int? matchedRevision = null;
            if (article.TranslatedFromId is int sourceId
                && dto.TranslatedFromRevision is int revision
                && revision != article.TranslatedFromRevision)
            {
                if (revision < 0 || revision > await _articleRepo.GetLatestRevisionNumberAsync(sourceId))
                {
                    return (false, AppErrors.ArticleTranslationRevisionInvalid, 0);
                }

                matchedRevision = revision;
            }

            List<string> tagNames;
            string? newSlug = null;
            try
            {
                tagNames = TagRules.NormalizeList(dto.Tags);
                if (!string.IsNullOrWhiteSpace(dto.Slug))
                {
                    newSlug = await _slugs.ChooseAsync(dto.Slug, dto.Title, article.Locale, articleId);
                }
            }
            catch (ValidationException ex)
            {
                return (false, ex.Error, 0);
            }

            if (mode == SaveMode.ReviewIfPublished && article.Status == ArticleStatus.Published)
            {
                var pending = await BuildPendingSnapshotAsync(
                    articleId, existingParagraphs, incomingParagraphs, dto.Title, normalizedInfobox, dto.Summary,
                    incomingRelatedLinks, tagNames, seo, newSlug);
                return await SavePendingAsync(article, pending, authorId, dto.EditComment);
            }

            try
            {
                await _uow.BeginTransactionAsync();

                await DeleteRemovedParagraphsAsync(existingParagraphs, incomingParagraphs);
                UpdateExistingParagraphs(existingParagraphs, incomingParagraphs);
                await AddNewParagraphsAsync(articleId, incomingParagraphs);
                UpdateArticleMetadata(article, dto.Title, normalizedInfobox, dto.Summary, incomingRelatedLinks);
                ArticleLinkIndex.Apply(article, incomingParagraphs.SelectMany(p => p.Opinions).Select(o => o.Content));
                await _tags.ApplyAsync(article, tagNames);
                ArticleSeo.Apply(article, seo);
                if (newSlug is not null)
                {
                    await _slugs.ChangeAsync(article, newSlug);
                }

                if (matchedRevision is not null)
                {
                    article.TranslatedFromRevision = matchedRevision;
                }

                if (mode == SaveMode.Apply)
                {
                    await _uow.SaveChangesAsync();
                    if (inTransaction is not null)
                    {
                        await inTransaction(article);
                    }

                    await _uow.CommitAsync();
                    return (true, null, article.Version);
                }

                article.Version++;
                await _uow.SaveChangesAsync();
                var published = article.Status == ArticleStatus.Published;
                var written = await WriteRevisionAsync(
                    articleId, authorId, dto.EditComment, previousPublishedId: published ? article.PublishedRevisionId : null);
                if (published)
                {
                    // A live save of a Published article is what readers are served now (A-04b, #253);
                    // an edit waiting for review, if any, is part of it.
                    article.PublishedRevisionId = written.Id;
                    await _uow.SaveChangesAsync();
                }

                await DropSavedDraftAsync(authorId, articleId);
                await _uow.CommitAsync();
                return (true, null, article.Version);
            }
            catch (DbUpdateConcurrencyException)
            {
                // Another save of the same version was written first (Article.Version is a concurrency token).
                await _uow.RollbackAsync();
                throw new ConflictException(AppErrors.ArticleVersionConflict);
            }
            catch
            {
                await _uow.RollbackAsync();
                return (false, AppErrors.ArticleContentUpdateFailed, 0);
            }
        }

        private async Task DropMissingSourcesAsync(List<ParagraphDto> paragraphs)
        {
            var opinions = paragraphs.SelectMany(p => p.Opinions).ToList();
            var ids = opinions.SelectMany(o => o.Sources).Select(c => c.SourceId).Distinct().ToList();
            if (ids.Count == 0) return;

            var existing = await _paragraphRepo.GetExistingSourceIdsAsync(ids);
            foreach (var opinion in opinions)
            {
                opinion.Sources = opinion.Sources.Where(c => existing.Contains(c.SourceId)).ToList();
            }
        }

        /// <summary>
        /// The snapshot a save would write, built on an untracked copy of the working copy so nothing
        /// that readers are served changes (A-04b, #253). New paragraphs and opinions have no id in it
        /// (as in snapshots before version 4); approval creates them.
        /// </summary>
        private async Task<ArticleSnapshotDto> BuildPendingSnapshotAsync(
            int articleId,
            List<Paragraph> existingParagraphs,
            List<ParagraphDto> incomingParagraphs,
            string title,
            ArticleInfoboxCreateDto? infobox,
            string? summary,
            List<ArticleRelatedLinkCreateDto>? relatedLinks,
            List<string> tagNames,
            ArticleSeoDto seo,
            string? newSlug)
        {
            var copy = await _articleRepo.GetByIdWithContentUntrackedAsync(articleId)
                ?? throw new NotFoundException(AppErrors.ArticleNotFound);
            var incomingIds = incomingParagraphs.Where(p => p.Id != 0).Select(p => p.Id).ToHashSet();
            foreach (var removed in copy.Paragraphs.Where(p => !incomingIds.Contains(p.Id)).ToList())
            {
                copy.Paragraphs.Remove(removed);
            }

            UpdateExistingParagraphs(copy.Paragraphs.ToList(), incomingParagraphs);
            foreach (var incoming in incomingParagraphs.Where(p => p.Id == 0))
            {
                copy.Paragraphs.Add(NewParagraph(articleId, incoming));
            }

            var citations = copy.Paragraphs.SelectMany(p => p.Opinions).SelectMany(o => o.Sources).ToList();
            var sources = await _paragraphRepo.GetSourcesAsync(citations.Select(c => c.SourceId).Distinct().ToList());
            foreach (var citation in citations)
            {
                citation.Source = sources[citation.SourceId];
            }

            UpdateArticleMetadata(copy, title, infobox, summary, relatedLinks);
            foreach (var link in copy.RelatedLinks)
            {
                var related = await _articleRepo.GetByIdAsync(link.RelatedArticleId)
                    ?? throw new ValidationException(AppErrors.RelatedArticleNotFound(link.RelatedArticleId));
                link.RelatedArticle = new Article { Id = related.Id, Title = related.Title, Slug = related.Slug };
            }

            ArticleSeo.Apply(copy, seo);
            if (newSlug is not null)
            {
                copy.Slug = newSlug;
            }

            var snapshot = ArticleSnapshots.From(copy);
            return snapshot with
            {
                Tags = tagNames,
                Paragraphs = snapshot.Paragraphs
                    .Select(p => p with
                    {
                        Id = p.Id == 0 ? null : p.Id,
                        Opinions = p.Opinions.Select(o => o with { Id = o.Id == 0 ? null : o.Id }).ToList(),
                    })
                    .ToList(),
            };
        }

        /// <summary>
        /// Writes an edit of a Published article as a revision waiting for review (A-04b, #253): the
        /// working copy, its date and what readers are served stay; the version moves, so the editor's
        /// next save is based on this one. An article published before its published revision was
        /// recorded gets the one it is served from (the latest before this save).
        /// </summary>
        private async Task<(bool Success, AppError? Error, int Version)> SavePendingAsync(
            Article article, ArticleSnapshotDto snapshot, int? authorId, string? comment)
        {
            try
            {
                await _uow.BeginTransactionAsync();
                article.PublishedRevisionId ??= await _articleRepo.GetLatestRevisionIdAsync(article.Id);
                article.Version++;
                await _uow.SaveChangesAsync();
                await WriteRevisionAsync(article.Id, authorId, comment, snapshot);
                await DropSavedDraftAsync(authorId, article.Id);
                await _uow.CommitAsync();
                return (true, null, article.Version);
            }
            catch (DbUpdateConcurrencyException)
            {
                await _uow.RollbackAsync();
                throw new ConflictException(AppErrors.ArticleVersionConflict);
            }
            catch
            {
                await _uow.RollbackAsync();
                return (false, AppErrors.ArticleContentUpdateFailed, 0);
            }
        }

        private static AppError? CheckEditComment(string? comment)
            => comment is not null && comment.Trim().Length > Infrastructure.Data.MktbaDbContext.RevisionCommentMaxLength
                ? AppErrors.RevisionCommentTooLong
                : null;

        /// <summary>
        /// Appends the next revision: a snapshot of the working copy as just saved. Call inside the
        /// save's transaction, after its changes are flushed. With <paramref name="pending"/> (an edit of a
        /// Published article waiting for review, A-04b #253) that snapshot is written instead and no
        /// scholar is asked to review again: readers still see the published text.
        /// </summary>
        private async Task<ArticleRevision> WriteRevisionAsync(
            int articleId, int? authorId, string? comment, ArticleSnapshotDto? pending = null, int? previousPublishedId = null)
        {
            ArticleSnapshotDto snapshot;
            DateTime createdAt;
            if (pending is null)
            {
                var saved = await _articleRepo.GetByIdWithContentUntrackedAsync(articleId)
                    ?? throw new NotFoundException(AppErrors.ArticleNotFound);
                snapshot = ArticleSnapshots.From(saved);
                createdAt = saved.UpdatedAt;
            }
            else
            {
                snapshot = pending;
                createdAt = _clock.GetUtcNow().UtcDateTime;
            }

            var number = await _articleRepo.GetLatestRevisionNumberAsync(articleId) + 1;
            var schools = await _articleRepo.GetReviewScopeSchoolsAsync();
            var revision = new ArticleRevision
            {
                ArticleId = articleId,
                Number = number,
                CreatedAt = createdAt,
                AuthorId = authorId,
                Comment = NormalizeOptionalText(comment),
                Snapshot = ArticleSnapshots.Serialize(snapshot),
                // What a scholar's review covers (V-05, #121): whether this save is a substantial edit.
                Fingerprints = Verification.ReviewFingerprints.For(
                    snapshot, schools.Select(school => new Verification.ReviewScopeSchool(school.Slug, school.Id))),
            };
            await _articleRepo.AddRevisionAsync(revision);
            await _uow.SaveChangesAsync();
            if (_notifications is not null && pending is null)
            {
                // The re-review requests (V-09, #125) are stored in the save's transaction too.
                await _notifications.NotifyStaleReviewsAsync(articleId, revision.Id, authorId, CancellationToken.None, previousPublishedId);
                await _uow.SaveChangesAsync();
            }
        
            return revision;
        }

        /// <summary>
        /// Deletes the saving user's autosaved draft (E-02, #75) — of this article, or of a new article
        /// when <paramref name="articleId"/> is null —, which the revision just written replaces. Call
        /// inside the save's transaction.
        /// </summary>
        private async Task DropSavedDraftAsync(int? userId, int? articleId)
        {
            if (userId is not int id) return;
            await _drafts.RemoveAsync(id, articleId);
            await _uow.SaveChangesAsync();
        }

        private static AppError? CheckPlainParagraphSchools(IEnumerable<List<List<int>>> paragraphsOpinionSchoolIds)
        {
            foreach (var opinionSchoolIds in paragraphsOpinionSchoolIds)
            {
                var error = ParagraphRules.CheckPlainParagraphSchools(opinionSchoolIds);
                if (error is not null) return error;
            }

            return null;
        }

        private async Task<bool> ValidateArticleExistsAsync(int articleId, int dtoId)
        {
            if (articleId != dtoId) return false;
            return await _articleRepo.GetByIdAsync(articleId) is not null;
        }

        /// <summary>
        /// Validates paragraphs coming in as create DTOs. No paragraphs is valid (#188): an article
        /// without text yet, such as a section of the tree, is created and renamed through this save.
        /// </summary>
        internal (bool IsValid, AppError? Error) ValidateOrder(List<ParagraphCreateDto> paragraphs)
        {
            // A client may send null in the place of a paragraph, its opinions or one of them.
            if (paragraphs.Any(p => p is null || p.Opinions is null || p.Opinions.Any(o => o is null)))
                return (false, AppErrors.ArticleParagraphOrderInvalid);

            var orders = paragraphs.Select(p => p.Order).Distinct().OrderBy(o => o).ToList();

            if (orders.Any(o => o < 1))
                return (false, AppErrors.ArticleParagraphOrderInvalid);

            if (orders.Count != (orders.Any() ? orders.Max() : 0))
                return (false, AppErrors.ArticleParagraphOrderNotContiguous);

            // Each order slot must have exactly one IsDefault=true opinion
            var slotGroups = paragraphs.GroupBy(p => p.Order);
            foreach (var slot in slotGroups)
            {
                var allOpinions = slot.SelectMany(p => p.Opinions).ToList();
                if (!allOpinions.Any())
                    return (false, AppErrors.ArticleSlotOpinionsRequired(slot.Key));

                var defaultCount = allOpinions.Count(o => o.IsDefault);
                if (defaultCount != 1)
                    return (false, AppErrors.ArticleSlotDefaultOpinionRequired(slot.Key));
            }

            return (true, null);
        }

        /// <summary>Validates paragraphs coming in as read/update DTOs; no paragraphs is valid, as in <see cref="ValidateOrder"/>.</summary>
        internal (bool IsValid, AppError? Error) ValidateOrderDto(List<ParagraphDto> paragraphs)
        {
            if (paragraphs.Any(p => p is null || p.Opinions is null || p.Opinions.Any(o => o is null)))
                return (false, AppErrors.ArticleParagraphOrderInvalid);

            var orders = paragraphs.Select(p => p.Order).Distinct().OrderBy(o => o).ToList();

            if (orders.Any(o => o < 1))
                return (false, AppErrors.ArticleParagraphOrderInvalid);

            if (orders.Count != (orders.Any() ? orders.Max() : 0))
                return (false, AppErrors.ArticleParagraphOrderNotContiguous);

            foreach (var slot in paragraphs)
            {
                if (!slot.Opinions.Any())
                    return (false, AppErrors.ArticleSlotOpinionsRequired(slot.Order));

                var defaultCount = slot.Opinions.Count(o => o.IsDefault);
                if (defaultCount != 1)
                    return (false, AppErrors.ArticleSlotDefaultOpinionRequired(slot.Order));
            }

            return (true, null);
        }

        private static bool ValidateIncomingIds(IEnumerable<ParagraphDto> incomingParagraphs, HashSet<int> existingIdsSet)
        {
            var incomingExistingIds = incomingParagraphs.Where(p => p.Id != 0).Select(p => p.Id);
            return incomingExistingIds.All(id => existingIdsSet.Contains(id));
        }

        private async Task<(bool IsValid, AppError? Error)> ValidateRelatedLinksAsync(
            List<ArticleRelatedLinkCreateDto>? links, int articleId)
        {
            if (links is null || links.Count == 0)
                return (true, null);

            if (links.Any(l => l.RelatedArticleId == articleId))
                return (false, AppErrors.ArticleRelatedLinkSelf);

            foreach (var link in links)
            {
                if (await _articleRepo.GetByIdAsync(link.RelatedArticleId) is null)
                    return (false, AppErrors.RelatedArticleNotFound(link.RelatedArticleId));
            }

            return (true, null);
        }

        internal (bool IsValid, AppError? Error) ValidateInfobox(ArticleInfoboxCreateDto? infobox)
        {
            if (infobox is null)
            {
                return (true, null);
            }

            var fields = infobox.Fields ?? new List<ArticleInfoboxFieldCreateDto>();

            if (fields.Count == 0)
            {
                return (true, null);
            }

            var orders = fields.Select(field => field.Order).ToList();
            if (orders.Any(order => order < 1))
            {
                return (false, AppErrors.InfoboxFieldOrderInvalid);
            }

            var distinctOrders = orders.Distinct().OrderBy(order => order).ToList();
            if (distinctOrders.Count != (distinctOrders.Any() ? distinctOrders.Max() : 0))
            {
                return (false, AppErrors.InfoboxFieldOrderNotContiguous);
            }

            if (fields.Any(field => string.IsNullOrWhiteSpace(field.Key)))
            {
                return (false, AppErrors.InfoboxFieldKeyRequired);
            }

            if (fields.Any(field => string.IsNullOrWhiteSpace(field.Label)))
            {
                return (false, AppErrors.InfoboxFieldLabelRequired);
            }

            if (fields.Any(field => string.IsNullOrWhiteSpace(field.Value)))
            {
                return (false, AppErrors.InfoboxFieldValueRequired);
            }

            return (true, null);
        }

        internal ArticleInfoboxCreateDto? NormalizeInfobox(ArticleInfoboxCreateDto? infobox)
        {
            if (infobox is null)
            {
                return null;
            }

            var title = NormalizeOptionalText(infobox.Title);
            var subtitle = NormalizeOptionalText(infobox.Subtitle);
            var fields = (infobox.Fields ?? new List<ArticleInfoboxFieldCreateDto>())
                .Select(field => new ArticleInfoboxFieldCreateDto(
                    field.Order,
                    field.Key.Trim(),
                    field.Label.Trim(),
                    field.Value.Trim()))
                .Where(field => !string.IsNullOrWhiteSpace(field.Label) || !string.IsNullOrWhiteSpace(field.Value) || !string.IsNullOrWhiteSpace(field.Key))
                .OrderBy(field => field.Order)
                .ToList();

            if (title is null && subtitle is null && fields.Count == 0)
            {
                return null;
            }

            return new ArticleInfoboxCreateDto(title, subtitle, fields);
        }

        private static string? NormalizeOptionalText(string? value)
            => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        private static ArticleContentDto BuildArticleContentDto(Article article, bool includeUnpublishedLinks)
        {
            var paragraphDtos = article.Paragraphs
                .OrderBy(p => p.Order)
                .Select(p => new ParagraphDto
                {
                    Id = p.Id,
                    Order = p.Order,
                    Opinions = p.Opinions.Select(o => new OpinionDto
                    {
                        Id = o.Id,
                        Content = o.Content,
                        IsDefault = o.IsDefault,
                        SchoolIds = o.OpinionSchools.Select(os => os.SchoolId).ToList(),
                        Sources = OpinionCitations.ToDto(o)
                    }).ToList()
                })
                .ToList();

            var citedSources = article.Paragraphs
                .OrderBy(p => p.Order)
                .SelectMany(p => p.Opinions)
                .SelectMany(o => o.Sources.OrderBy(c => c.Order).ThenBy(c => c.Id))
                .Select(c => c.Source)
                .DistinctBy(s => s.Id)
                .Select(SourceService.ToDto)
                .ToList();

            return new ArticleContentDto(
                article.Id,
                article.Title,
                paragraphDtos,
                MapInfobox(article),
                article.Summary,
                ArticleTagAssigner.NamesOf(article),
                MapRelatedLinks(article, includeUnpublishedLinks),
                article.Slug,
                article.PublishedAt,
                article.UpdatedAt,
                Locale: article.Locale,
                TranslationGroupId: article.TranslationGroupId,
                Seo: ArticleSeo.From(article),
                Meta: ArticleSeo.Resolve(article),
                Sources: citedSources,
                TagLinks: article.TagLinks.OrderBy(l => l.Order).Select(l => new ArticleTagDto(l.Tag.Name, l.Tag.Slug)).ToList(),
                Version: article.Version);
        }

        private static ArticleInfoboxDto? MapInfobox(Article article)
        {
            var fields = article.InfoboxFields
                .OrderBy(field => field.Order)
                .Select(field => new ArticleInfoboxFieldDto(field.Id, field.Order, field.Key, field.Label, field.Value))
                .ToList();

            if (string.IsNullOrWhiteSpace(article.InfoboxTitle)
                && string.IsNullOrWhiteSpace(article.InfoboxSubtitle)
                && fields.Count == 0)
            {
                return null;
            }

            return new ArticleInfoboxDto(article.InfoboxTitle, article.InfoboxSubtitle, fields);
        }

        private static List<ArticleRelatedLinkDto>? MapRelatedLinks(Article article, bool includeUnpublished)
        {
            var links = article.RelatedLinks
                .Where(link => includeUnpublished || link.RelatedArticle.Status == ArticleStatus.Published)
                .ToList();
            if (links.Count == 0)
                return null;

            return links
                .OrderBy(link => link.Order)
                .Select(link => new ArticleRelatedLinkDto(
                    link.Id,
                    link.RelatedArticleId,
                    link.RelatedArticle.Title,
                    link.Order,
                    link.RelatedArticle.Slug))
                .ToList();
        }

        private async Task DeleteRemovedParagraphsAsync(List<Paragraph> existingParagraphs, List<ParagraphDto> incomingParagraphs)
        {
            var incomingIds = incomingParagraphs.Where(p => p.Id != 0).Select(p => p.Id).ToHashSet();
            var toDelete = existingParagraphs.Where(p => !incomingIds.Contains(p.Id)).ToList();
            foreach (var p in toDelete)
                await _paragraphRepo.DeleteAsync(p);
        }

        private void UpdateExistingParagraphs(List<Paragraph> existingParagraphs, List<ParagraphDto> incomingParagraphs)
        {
            var existingMap = existingParagraphs.ToDictionary(p => p.Id);
            foreach (var incoming in incomingParagraphs.Where(p => p.Id != 0))
            {
                var entity = existingMap[incoming.Id];
                entity.Order = incoming.Order;
                ReconcileOpinions(entity, incoming.Opinions);
            }
        }

        /// <summary>
        /// Brings the paragraph's opinions to <paramref name="incoming"/> in place (#313): an opinion
        /// whose id is one of this paragraph's is updated and keeps its id, the paragraph's opinions not
        /// sent are deleted, and every other opinion — id 0, or an id this paragraph does not have — is
        /// added as new. An opinion is never removed and re-added under its own key: only the
        /// relational provider turns that into an update, the InMemory one fails the save.
        /// </summary>
        private static void ReconcileOpinions(Paragraph paragraph, List<OpinionDto> incoming)
        {
            var kept = paragraph.Opinions.ToDictionary(o => o.Id);
            var sent = incoming.Where(o => o.Id > 0 && kept.ContainsKey(o.Id)).Select(o => o.Id).ToHashSet();
            foreach (var removed in paragraph.Opinions.Where(o => !sent.Contains(o.Id)).ToList())
            {
                paragraph.Opinions.Remove(removed);
            }

            foreach (var opinionDto in incoming)
            {
                if (opinionDto.Id > 0 && kept.TryGetValue(opinionDto.Id, out var opinion) && sent.Remove(opinionDto.Id))
                {
                    opinion.Content = opinionDto.Content;
                    opinion.IsDefault = opinionDto.IsDefault;
                    var schoolIds = opinionDto.SchoolIds.ToHashSet();
                    foreach (var link in opinion.OpinionSchools.Where(s => !schoolIds.Contains(s.SchoolId)).ToList())
                    {
                        opinion.OpinionSchools.Remove(link);
                    }
                    foreach (var schoolId in schoolIds.Except(opinion.OpinionSchools.Select(s => s.SchoolId)).ToList())
                    {
                        opinion.OpinionSchools.Add(new OpinionSchool { SchoolId = schoolId });
                    }
                    opinion.Sources.Clear();
                    OpinionCitations.AddTo(opinion, opinionDto.Sources);
                    continue;
                }

                var added = new Opinion
                {
                    Content = opinionDto.Content,
                    IsDefault = opinionDto.IsDefault,
                };
                foreach (var schoolId in opinionDto.SchoolIds)
                {
                    added.OpinionSchools.Add(new OpinionSchool { SchoolId = schoolId });
                }
                OpinionCitations.AddTo(added, opinionDto.Sources);
                paragraph.Opinions.Add(added);
            }
        }

        private async Task AddNewParagraphsAsync(int articleId, List<ParagraphDto> incomingParagraphs)
        {
            foreach (var incoming in incomingParagraphs.Where(p => p.Id == 0))
            {
                await _paragraphRepo.AddAsync(NewParagraph(articleId, incoming));
            }
        }

        private static Paragraph NewParagraph(int articleId, ParagraphDto incoming)
        {
            var paragraph = new Paragraph
            {
                ArticleId = articleId,
                Order = incoming.Order,
            };

            foreach (var opinionDto in incoming.Opinions)
            {
                var opinion = new Opinion
                {
                    Content = opinionDto.Content,
                    IsDefault = opinionDto.IsDefault,
                };
                foreach (var schoolId in opinionDto.SchoolIds)
                {
                    opinion.OpinionSchools.Add(new OpinionSchool { SchoolId = schoolId });
                }
                OpinionCitations.AddTo(opinion, opinionDto.Sources);
                paragraph.Opinions.Add(opinion);
            }

            return paragraph;
        }

        private void UpdateArticleMetadata(
            Article article,
            string title,
            ArticleInfoboxCreateDto? infobox,
            string? summary,
            List<ArticleRelatedLinkCreateDto>? relatedLinks)
        {
            article.Title = title;
            article.UpdatedAt = _clock.GetUtcNow().UtcDateTime;
            article.InfoboxTitle = infobox?.Title;
            article.InfoboxSubtitle = infobox?.Subtitle;
            article.Summary = NormalizeOptionalText(summary);

            article.InfoboxFields.Clear();
            foreach (var field in infobox?.Fields ?? Enumerable.Empty<ArticleInfoboxFieldCreateDto>())
            {
                article.InfoboxFields.Add(new ArticleInfoboxField
                {
                    ArticleId = article.Id,
                    Order = field.Order,
                    Key = field.Key,
                    Label = field.Label,
                    Value = field.Value,
                });
            }

            article.RelatedLinks.Clear();
            foreach (var link in relatedLinks ?? Enumerable.Empty<ArticleRelatedLinkCreateDto>())
            {
                article.RelatedLinks.Add(new ArticleRelatedLink
                {
                    ArticleId = article.Id,
                    RelatedArticleId = link.RelatedArticleId,
                    Order = link.Order
                });
            }
        }
    }
}
