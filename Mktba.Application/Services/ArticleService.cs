using AutoMapper;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Services.IndexNow;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services
{
    public class ArticleService
    {
        private readonly ArticleRepository _articleRepository;
        private readonly IMapper _mapper;
        private readonly TimeProvider _clock;
        private readonly ISearchEngineNotifier _searchEngines;
        private readonly AuditLogRepository _auditLog;
        private readonly ArticleContentService? _content;
        private readonly TimeSpan _trashRetention;

        public ArticleService(
            ArticleRepository articleRepository, IMapper mapper, TimeProvider clock, ISearchEngineNotifier searchEngines, AuditLogRepository auditLog,
            ArticleContentService? content = null, IOptions<TrashOptions>? trashOptions = null)
        {
            _trashRetention = (trashOptions?.Value ?? new TrashOptions()).Retention;
            _auditLog = auditLog;
            _content = content;
            _articleRepository = articleRepository;
            _mapper = mapper;
            _clock = clock;
            _searchEngines = searchEngines;
        }

        /// <summary>The articles <paramref name="viewer"/> may see, each with the status moves the viewer may make.</summary>
        public async Task<IEnumerable<ArticleReadDto>> GetAllAsync(ArticleViewer viewer)
        {
            var articles = await _articleRepository.GetAllWithParagraphsAsync(viewer);
            return articles.Select(article => ToReadDto(article, viewer)).ToList();
        }

        /// <summary>
        /// Article counts for the admin dashboard over the articles <paramref name="viewer"/> may see,
        /// counted in the database instead of loading every article with its content (A-07, #95).
        /// </summary>
        public async Task<ArticleSummaryDto> GetSummaryAsync(ArticleViewer viewer, CancellationToken cancellationToken = default)
        {
            var counts = await _articleRepository.GetSummaryCountsAsync(viewer, cancellationToken);
            int Count(ArticleStatus status) => counts.CountByStatus.GetValueOrDefault(status);
            var total = counts.CountByStatus.Values.Sum();
            return new ArticleSummaryDto
            {
                Total = total,
                WithContent = counts.WithContent,
                Empty = total - counts.WithContent,
                ByStatus = new ArticleStatusCountsDto
                {
                    Draft = Count(ArticleStatus.Draft),
                    InReview = Count(ArticleStatus.InReview),
                    Published = Count(ArticleStatus.Published),
                    Archived = Count(ArticleStatus.Archived),
                },
            };
        }

        /// <summary>The largest page of the admin article list, and the most articles one bulk action takes.</summary>
        public const int MaxPageSize = 100;

        /// <summary>The page size of the admin article list when the request gives none.</summary>
        public const int DefaultPageSize = 20;

        /// <summary>
        /// One page of the admin article list (A-02, #34): only the articles <paramref name="viewer"/>
        /// may see, each with the status moves the viewer may make. A page below 1 is the first, the
        /// page size is kept within 1 to <see cref="MaxPageSize"/>; a page past the end is empty.
        /// </summary>
        public async Task<ArticleListPageDto> GetListAsync(ArticleListQuery query, ArticleViewer viewer)
        {
            var bounded = query with
            {
                Page = Math.Max(query.Page, 1),
                PageSize = Math.Clamp(query.PageSize, 1, MaxPageSize),
                Tag = string.IsNullOrWhiteSpace(query.Tag) ? null : TagRules.KeyOf(TagRules.Normalize(query.Tag)),
            };
            var (rows, total) = await _articleRepository.GetListPageAsync(bounded, viewer);
            var editable = rows.Where(row => viewer.CanEdit(row.AuthorId, row.CoAuthorIds)).Select(row => row.Id).ToList();
            var lastChanges = await _articleRepository.GetLatestStatusChangesAsync(editable);
            return new ArticleListPageDto
            {
                Items = rows.Select(row => ToListItemDto(row, viewer, lastChanges.GetValueOrDefault(row.Id))).ToList(),
                Total = total,
                Page = bounded.Page,
                PageSize = bounded.PageSize,
            };
        }

        private static ArticleListItemDto ToListItemDto(ArticleListRow row, ArticleViewer viewer, ArticleStatusChange? lastChange) => new()
        {
            Id = row.Id,
            Title = row.Title,
            Slug = row.Slug,
            Locale = row.Locale,
            Status = row.Status,
            AllowedTransitions = ArticleStatusTransitions.AllowedFrom(row.Status)
                .Where(target => viewer.CanChangeStatus(row.Status, target, row.AuthorId, row.CoAuthorIds))
                .ToList(),
            ParentArticleId = row.ParentArticleId,
            AuthorId = row.AuthorId,
            Tags = row.Tags.ToList(),
            ParagraphCount = row.ParagraphCount,
            CanEdit = viewer.CanEdit(row.AuthorId, row.CoAuthorIds),
            CreatedAt = row.CreatedAt,
            UpdatedAt = row.UpdatedAt,
            PublishedAt = row.PublishedAt,
            LastStatusChange = lastChange is null ? null : ToStatusChangeEntryDto(lastChange),
        };

        /// <summary>One article; one <paramref name="viewer"/> may not see counts as missing.</summary>
        public async Task<ArticleReadDto?> GetByIdAsync(int id, ArticleViewer viewer)
        {
            var article = await _articleRepository.GetByIdWithCoAuthorsAsync(id);
            return article is null || !viewer.CanSee(article)
                ? null
                : await WithLastStatusChangeAsync(ToReadDto(article, viewer), article, viewer);
        }

        /// <summary>
        /// The moderation queue (A-04, #87): every article waiting for review, submitted longest ago
        /// first, with the revisions a reviewer compares — the one last published (if any) and the newest.
        /// Who may read it is checked by the API (reviewers only).
        /// </summary>
        /// <exception cref="ValidationException">The locale is not supported (locale_unsupported).</exception>
        public async Task<List<ReviewQueueItemDto>> GetReviewQueueAsync(string? requestedLocale)
        {
            var locale = string.IsNullOrWhiteSpace(requestedLocale)
                ? null
                : Locales.Normalize(requestedLocale) ?? throw new ValidationException(AppErrors.LocaleUnsupported(requestedLocale));

            var rows = await _articleRepository.GetReviewQueueAsync(locale);
            return rows.Select(row => new ReviewQueueItemDto
            {
                Id = row.Id,
                Title = row.Title,
                Slug = row.Slug,
                Locale = row.Locale,
                AuthorId = row.AuthorId,
                AuthorDisplayName = row.AuthorDisplayName,
                SubmittedAt = row.SubmittedAt,
                UpdatedAt = row.UpdatedAt,
                PublishedAt = row.PublishedAt,
                LatestRevisionNumber = row.LatestRevisionNumber,
                PublishedRevisionNumber = row.PublishedRevisionNumber,
                IsEditOfPublished = row.IsEditOfPublished,
            }).ToList();
        }

        /// <summary>
        /// Moves the article to <paramref name="target"/> if <see cref="ArticleStatusTransitions"/> allows it.
        /// The first move to Published sets <see cref="Article.PublishedAt"/>; later ones keep it.
        /// Every move to Published records the latest revision in <see cref="Article.PublishedRevisionId"/>.
        /// A status change is not a content save and leaves <see cref="Article.UpdatedAt"/> alone.
        /// Whether the caller may make the move is checked by the API before (U-02, #30);
        /// <paramref name="viewer"/> only shapes the returned <see cref="ArticleReadDto.AllowedTransitions"/>.
        /// Every move is logged in the same save as an <see cref="ArticleStatusChange"/> (A-04, #87)
        /// with <paramref name="comment"/> (trimmed, blank = none) and the latest revision number.
        /// A move into or out of Published, once saved, asks search engines to crawl the article's
        /// page again (<see cref="ISearchEngineNotifier"/>, O-12 #61).
        /// </summary>
        /// <param name="changedById">The user making the move, recorded in the log.</param>
        /// <exception cref="NotFoundException">The article does not exist.</exception>
        /// <exception cref="ValidationException">The transition is not allowed, or the comment is too long.</exception>
        /// <remarks>The move is also an entry of the audit log (U-09, #135), in the same save.</remarks>
        public async Task<ArticleReadDto> ChangeStatusAsync(
            int id, ArticleStatus target, ArticleViewer viewer, int? changedById = null, string? comment = null)
        {
            var trimmedComment = string.IsNullOrWhiteSpace(comment) ? null : comment.Trim();
            if (trimmedComment is { Length: > Infrastructure.Data.MktbaDbContext.StatusChangeCommentMaxLength })
            {
                throw new ValidationException(AppErrors.ArticleStatusCommentTooLong);
            }

            var article = await _articleRepository.GetByIdWithCoAuthorsAsync(id)
                ?? throw new NotFoundException(AppErrors.ArticleNotFound);

            if (!ArticleStatusTransitions.IsAllowed(article.Status, target))
            {
                throw new ValidationException(AppErrors.ArticleStatusTransitionInvalid(article.Status, target));
            }

            // A-04b (#253): leaving Published, an edit waiting for review becomes the working copy, so the
            // article is edited and later published from its newest revision, as every non-Published one is.
            if (article.Status == ArticleStatus.Published && target != ArticleStatus.Published && _content is not null
                && await _articleRepository.GetPendingEditAsync(id) is { } pending)
            {
                await _content.ApplyRevisionAsync(id, pending.LatestRevisionNumber, _ => Task.CompletedTask);
            }

            var now = _clock.GetUtcNow().UtcDateTime;
            var latestRevisionNumber = await _articleRepository.GetLatestRevisionNumberAsync(id);
            await _articleRepository.AddStatusChangeAsync(new ArticleStatusChange
            {
                ArticleId = id,
                FromStatus = article.Status,
                ToStatus = target,
                ChangedById = changedById,
                ChangedAt = now,
                RevisionNumber = latestRevisionNumber == 0 ? null : latestRevisionNumber,
                Comment = trimmedComment,
            });
            _auditLog.Add(new AuditLogEntry
            {
                OccurredAt = now,
                ActorId = changedById,
                Action = AuditAction.ArticleStatusChanged,
                ArticleId = id,
                ArticleTitle = article.Title,
                FromValue = article.Status.ToString(),
                ToValue = target.ToString(),
            });

            var wasPublished = article.Status == ArticleStatus.Published;
            article.Status = target;
            if (target == ArticleStatus.Published)
            {
                article.PublishedAt ??= now;
                article.PublishedRevisionId = await _articleRepository.GetLatestRevisionIdAsync(id);
            }

            await _articleRepository.UpdateAsync(article);
            await _articleRepository.SaveChangesAsync();
            if (wasPublished || target == ArticleStatus.Published)
            {
                _searchEngines.ArticleChanged(article.Locale, article.Slug);
            }

            return await WithLastStatusChangeAsync(ToReadDto(article, viewer), article, viewer);
        }

        /// <summary>
        /// A reviewer's decision on the edit of a Published article waiting for review (A-04b, #253).
        /// Approval brings what readers are served to the newest revision — the working copy, search
        /// text, links and tags with it — and moves <see cref="Article.PublishedRevisionId"/> there; a
        /// return leaves readers on the published revision and the edit with its author, out of the queue
        /// until their next save. Both are logged as a Published → Published <see cref="ArticleStatusChange"/>
        /// with the newest revision's number and <paramref name="comment"/>, and in the audit log, in the
        /// same save. Who may decide is checked by the API (reviewers only).
        /// </summary>
        /// <exception cref="NotFoundException">No such article, or it has no edit waiting for review (article_pending_edit_not_found).</exception>
        /// <exception cref="ConflictException">A newer revision than <paramref name="revisionNumber"/> was saved (article_pending_edit_changed).</exception>
        /// <exception cref="ValidationException">The comment is too long, or the newest revision no longer fits (approval).</exception>
        public async Task<ArticleReadDto> DecidePendingEditAsync(
            int id, bool approve, int revisionNumber, ArticleViewer viewer, int? decidedById = null, string? comment = null)
        {
            var trimmedComment = string.IsNullOrWhiteSpace(comment) ? null : comment.Trim();
            if (trimmedComment is { Length: > Infrastructure.Data.MktbaDbContext.StatusChangeCommentMaxLength })
            {
                throw new ValidationException(AppErrors.ArticleStatusCommentTooLong);
            }

            var article = await _articleRepository.GetByIdWithCoAuthorsAsync(id)
                ?? throw new NotFoundException(AppErrors.ArticleNotFound);
            var pending = await _articleRepository.GetPendingEditAsync(id);
            if (pending is null || (!approve && pending.ReturnedAt is not null))
            {
                throw new NotFoundException(AppErrors.ArticlePendingEditNotFound);
            }

            if (pending.LatestRevisionNumber != revisionNumber)
            {
                throw new ConflictException(AppErrors.ArticlePendingEditChanged(pending.LatestRevisionNumber));
            }

            var now = _clock.GetUtcNow().UtcDateTime;
            async Task LogAsync()
            {
                await _articleRepository.AddStatusChangeAsync(new ArticleStatusChange
                {
                    ArticleId = id,
                    FromStatus = ArticleStatus.Published,
                    ToStatus = ArticleStatus.Published,
                    ChangedById = decidedById,
                    ChangedAt = now,
                    RevisionNumber = pending.LatestRevisionNumber,
                    Comment = trimmedComment,
                });
                _auditLog.Add(new AuditLogEntry
                {
                    OccurredAt = now,
                    ActorId = decidedById,
                    Action = approve ? AuditAction.ArticleEditApproved : AuditAction.ArticleEditReturned,
                    ArticleId = id,
                    ArticleTitle = article.Title,
                    FromValue = pending.PublishedRevisionNumber.ToString(System.Globalization.CultureInfo.InvariantCulture),
                    ToValue = pending.LatestRevisionNumber.ToString(System.Globalization.CultureInfo.InvariantCulture),
                });
            }

            if (approve)
            {
                var content = _content ?? throw new InvalidOperationException("Approving an edit needs the content service.");
                var oldSlug = article.Slug;
                await content.ApplyRevisionAsync(
                    id,
                    pending.LatestRevisionNumber,
                    async applied =>
                    {
                        applied.PublishedRevisionId = pending.LatestRevisionId;
                        await LogAsync();
                    },
                    pending.LatestAuthorId,
                    pending.PublishedRevisionId);
                _searchEngines.ArticleChanged(article.Locale, article.Slug);
                if (oldSlug != article.Slug)
                {
                    _searchEngines.ArticleChanged(article.Locale, oldSlug);
                }
            }
            else
            {
                await LogAsync();
                await _articleRepository.SaveChangesAsync();
            }

            return await WithLastStatusChangeAsync(ToReadDto(article, viewer), article, viewer);
        }

        /// <summary>Adds the latest logged move for a viewer who may edit the article; others get none.</summary>
        private async Task<ArticleReadDto> WithLastStatusChangeAsync(ArticleReadDto dto, Article article, ArticleViewer viewer)
        {
            if (!viewer.CanEdit(article))
            {
                return dto;
            }

            var change = await _articleRepository.GetLatestStatusChangeAsync(article.Id);
            dto.LastStatusChange = change is null ? null : ToStatusChangeEntryDto(change);
            return dto;
        }

        private static ArticleStatusChangeEntryDto ToStatusChangeEntryDto(ArticleStatusChange change) => new()
        {
            FromStatus = change.FromStatus,
            ToStatus = change.ToStatus,
            ChangedAt = change.ChangedAt,
            ChangedByDisplayName = change.ChangedBy?.DisplayName,
            Comment = change.Comment,
        };

        /// <summary>The article as <paramref name="viewer"/> sees it: only the status moves they may make are listed.</summary>
        private ArticleReadDto ToReadDto(Article article, ArticleViewer viewer)
        {
            var dto = _mapper.Map<ArticleReadDto>(article);
            var coAuthorIds = article.CoAuthors.Select(coAuthor => coAuthor.UserId).ToList();
            dto.AllowedTransitions.RemoveAll(target =>
                !viewer.CanChangeStatus(article.Status, target, article.AuthorId, coAuthorIds));
            return dto;
        }

        /// <summary>
        /// Moves the article under <paramref name="dto"/>'s parent at its index and renumbers the
        /// siblings it left and joined to 0..N-1, in one save. A move is structural: it writes no
        /// revision and leaves <see cref="Article.UpdatedAt"/> alone.
        /// </summary>
        /// <exception cref="NotFoundException">The article does not exist.</exception>
        /// <exception cref="ValidationException">The parent does not exist, or is the article or one of its descendants.</exception>
        public async Task<ArticleReadDto> MoveAsync(int id, ArticleMoveDto dto)
        {
            var article = await _articleRepository.GetByIdAsync(id)
                ?? throw new NotFoundException(AppErrors.ArticleNotFound);

            await PlaceAsync(article, dto.ParentArticleId, dto.Index);
            await _articleRepository.SaveChangesAsync();
            return _mapper.Map<ArticleReadDto>(article);
        }

        /// <summary>Validates the new parent, then stages the article's new position and both sibling renumberings.</summary>
        private async Task PlaceAsync(Article article, int? parentId, int? index)
        {
            if (parentId is int newParentId)
            {
                var parentIds = await _articleRepository.GetParentIdsAsync();
                if (!parentIds.ContainsKey(newParentId))
                {
                    throw new ValidationException(AppErrors.ArticleParentNotFound(newParentId));
                }

                if (ArticleTreeRules.IsSelfOrDescendant(parentIds, article.Id, newParentId))
                {
                    throw new ValidationException(AppErrors.ArticleMoveCycle);
                }
            }

            var oldParentId = article.ParentArticleId;
            var siblings = (await _articleRepository.GetSiblingsAsync(parentId))
                .Where(sibling => sibling.Id != article.Id)
                .ToList();
            siblings.Insert(Math.Clamp(index ?? siblings.Count, 0, siblings.Count), article);
            article.ParentArticleId = parentId;
            Renumber(siblings);

            if (oldParentId != parentId)
            {
                Renumber((await _articleRepository.GetSiblingsAsync(oldParentId))
                    .Where(sibling => sibling.Id != article.Id));
            }
        }

        private static void Renumber(IEnumerable<Article> siblings)
        {
            var order = 0;
            foreach (var sibling in siblings)
            {
                sibling.Order = order++;
            }
        }

        /// <summary>
        /// Moves the article to the trash (M-11, #133): it disappears from the site, the tree, search and
        /// every list, its siblings close the gap, and everything else — slug, content, revisions, drafts,
        /// files — is kept until it is restored or purged. A trashed article that had been published
        /// answers 410 Gone by slug.
        /// </summary>
        /// <exception cref="NotFoundException">No such article, or it is already in the trash.</exception>
        /// <exception cref="ValidationException"><c>article_has_children</c>: it has children outside the trash.</exception>
        public Task MoveToTrashAsync(int id, int? deletedById) => MoveToTrashAsync(id, deletedById, _clock.GetUtcNow().UtcDateTime);

        /// <param name="deletedAt">
        /// The trash time; one bulk operation gives the same to every article it trashes, which is how a
        /// subtree restore knows what was trashed together (#355).
        /// </param>
        private async Task MoveToTrashAsync(int id, int? deletedById, DateTime deletedAt)
        {
            var article = await _articleRepository.GetByIdAsync(id);
            if (article is null || article.DeletedAt is not null)
            {
                // Find returns an already tracked article without applying the trash filter.
                throw new NotFoundException(AppErrors.ArticleNotFound);
            }

            if (await _articleRepository.HasChildrenAsync(id))
            {
                throw new ValidationException(AppErrors.ArticleHasChildren);
            }

            article.DeletedAt = deletedAt;
            article.DeletedById = deletedById;
            AddAuditEntry(AuditAction.ArticleTrashed, article, deletedById);
            Renumber((await _articleRepository.GetSiblingsAsync(article.ParentArticleId))
                .Where(sibling => sibling.Id != article.Id));
            await _articleRepository.SaveChangesAsync();
            if (article.Status == ArticleStatus.Published)
            {
                _searchEngines.ArticleChanged(article.Locale, article.Slug);
            }
        }

        /// <summary>
        /// Moves the article and its whole subtree to the trash in one save, so the subtree goes together
        /// or not at all (A-02 follow-up, #198). Each article gets its own audit entry, descendants first;
        /// only the article's own siblings are renumbered: the subtree keeps its inner order.
        /// </summary>
        /// <exception cref="NotFoundException">No such article, or it is already in the trash.</exception>
        public Task MoveSubtreeToTrashAsync(int id, int? deletedById)
            => MoveSubtreeToTrashAsync(id, deletedById, _clock.GetUtcNow().UtcDateTime);

        private async Task MoveSubtreeToTrashAsync(int id, int? deletedById, DateTime now)
        {
            var article = await _articleRepository.GetByIdAsync(id);
            if (article is null || article.DeletedAt is not null)
            {
                throw new NotFoundException(AppErrors.ArticleNotFound);
            }

            var children = ChildrenLookup(await _articleRepository.GetTreeRowsAsync());
            var bottomUp = new List<int>();
            CollectBottomUp(id, children, new HashSet<int>(), bottomUp);
            var tracked = (await _articleRepository.GetByIdsAsync(bottomUp)).ToDictionary(entry => entry.Id);
            var trashed = new List<Article>();
            foreach (var articleId in bottomUp)
            {
                if (tracked.TryGetValue(articleId, out var entry) && entry.DeletedAt is null)
                {
                    entry.DeletedAt = now;
                    entry.DeletedById = deletedById;
                    AddAuditEntry(AuditAction.ArticleTrashed, entry, deletedById);
                    trashed.Add(entry);
                }
            }

            Renumber((await _articleRepository.GetSiblingsAsync(article.ParentArticleId))
                .Where(sibling => sibling.Id != article.Id));
            await _articleRepository.SaveChangesAsync();
            foreach (var entry in trashed.Where(entry => entry.Status == ArticleStatus.Published))
            {
                _searchEngines.ArticleChanged(entry.Locale, entry.Slug);
            }
        }

        /// <summary>
        /// What <see cref="BulkMoveToTrashAsync"/> would do with these ids, without changing anything: every
        /// article that would go (each selected one followed by its descendants) and the refusals.
        /// </summary>
        public async Task<ArticleBulkTrashPreviewDto> PreviewBulkTrashAsync(
            IReadOnlyList<int> ids, bool withChildren, CancellationToken cancellationToken = default)
        {
            var plan = PlanBulkTrash(await _articleRepository.GetTreeRowsAsync(cancellationToken), ids, withChildren);
            return new ArticleBulkTrashPreviewDto
            {
                Articles = plan.Articles,
                Refused = ids.Where(plan.Refused.ContainsKey)
                    .Select(id => new ArticleBulkItemResultDto { Id = id, Ok = false, Code = plan.Refused[id] })
                    .ToList(),
            };
        }

        /// <summary>
        /// Moves the selected articles to the trash (A-02 follow-up, #198) and answers per article, in the
        /// order of <paramref name="ids"/>. With <paramref name="withChildren"/>, every selected article
        /// without a selected ancestor goes with its whole subtree in one save (<see cref="MoveSubtreeToTrashAsync"/>);
        /// a selected descendant shares its ancestor's result. Without it, each article is trashed like a
        /// single delete, children before parents, so a parent whose children are all selected goes too,
        /// and one that keeps a child outside the selection is refused with <c>article_has_children</c>.
        /// </summary>
        public async Task<ArticleBulkResultDto> BulkMoveToTrashAsync(IReadOnlyList<int> ids, bool withChildren, int? deletedById)
        {
            var plan = PlanBulkTrash(await _articleRepository.GetTreeRowsAsync(), ids, withChildren);
            var codes = new Dictionary<int, string?>(plan.Refused.Select(pair => KeyValuePair.Create(pair.Key, (string?)pair.Value)));
            // One time for the whole operation, so its articles are restored together (#355).
            var deletedAt = _clock.GetUtcNow().UtcDateTime;
            foreach (var step in plan.Steps)
            {
                string? code = null;
                try
                {
                    if (withChildren)
                    {
                        await MoveSubtreeToTrashAsync(step.Id, deletedById, deletedAt);
                    }
                    else
                    {
                        await MoveToTrashAsync(step.Id, deletedById, deletedAt);
                    }
                }
                catch (AppException failure)
                {
                    code = failure.Error.Code;
                }

                foreach (var covered in step.Covers)
                {
                    codes[covered] = code;
                }
            }

            var result = new ArticleBulkResultDto();
            foreach (var id in ids)
            {
                var code = codes.GetValueOrDefault(id, AppErrors.ArticleNotFound.Code);
                result.Results.Add(new ArticleBulkItemResultDto { Id = id, Ok = code is null, Code = code });
            }

            return result;
        }

        /// <summary>One save of a bulk trash: the article trashed, and the selected ids whose result it decides.</summary>
        private sealed record BulkTrashStep(int Id, IReadOnlyList<int> Covers);

        private sealed record BulkTrashPlan(
            List<ArticleBulkTrashPreviewItemDto> Articles, Dictionary<int, string> Refused, List<BulkTrashStep> Steps);

        private static ILookup<int, ArticleTreeRow> ChildrenLookup(IEnumerable<ArticleTreeRow> rows)
            => rows.Where(row => row.ParentArticleId is not null)
                .OrderBy(row => row.Order)
                .ThenBy(row => row.Id)
                .ToLookup(row => row.ParentArticleId!.Value);

        /// <summary>Adds the subtree of <paramref name="id"/> to <paramref name="order"/>, every article after its descendants.</summary>
        private static void CollectBottomUp(int id, ILookup<int, ArticleTreeRow> children, HashSet<int> seen, List<int> order)
        {
            if (!seen.Add(id))
            {
                return;
            }

            foreach (var child in children[id])
            {
                CollectBottomUp(child.Id, children, seen, order);
            }

            order.Add(id);
        }

        /// <summary>
        /// Plans a bulk move to the trash over the hierarchy outside the trash: which articles go (for the
        /// preview, in tree order), which selected ids are refused, and the saves to make in order.
        /// </summary>
        private static BulkTrashPlan PlanBulkTrash(List<ArticleTreeRow> rows, IReadOnlyList<int> ids, bool withChildren)
        {
            var byId = rows.ToDictionary(row => row.Id);
            var children = ChildrenLookup(rows);
            var selected = ids.Where(byId.ContainsKey).ToHashSet();
            var refused = ids.Where(id => !byId.ContainsKey(id)).ToDictionary(id => id, _ => AppErrors.ArticleNotFound.Code);

            // The articles that go: with children, every selected subtree; without, a selected article
            // whose children (outside the trash) all go as well.
            var goes = new Dictionary<int, bool>();
            bool Goes(int id)
            {
                if (goes.TryGetValue(id, out var known))
                {
                    return known;
                }

                goes[id] = false; // guards a malformed cycle
                return goes[id] = withChildren
                    ? selected.Contains(id) || HasSelectedAncestor(id)
                    : selected.Contains(id) && children[id].All(child => Goes(child.Id));
            }

            bool HasSelectedAncestor(int id)
            {
                var seen = new HashSet<int>();
                for (var parent = byId[id].ParentArticleId; parent is int parentId && byId.ContainsKey(parentId) && seen.Add(parentId);
                    parent = byId[parentId].ParentArticleId)
                {
                    if (selected.Contains(parentId))
                    {
                        return true;
                    }
                }

                return false;
            }

            foreach (var id in selected.Where(id => !Goes(id)))
            {
                refused[id] = AppErrors.ArticleHasChildren.Code;
            }

            // The roots of what goes: selected articles whose parent does not go, in request order.
            var roots = ids.Distinct()
                .Where(id => selected.Contains(id) && Goes(id)
                    && !(byId[id].ParentArticleId is int parentId && byId.ContainsKey(parentId) && Goes(parentId)))
                .ToList();

            var articles = new List<ArticleBulkTrashPreviewItemDto>();
            var steps = new List<BulkTrashStep>();
            var visited = new HashSet<int>();
            foreach (var root in roots)
            {
                var subtree = new List<int>();
                void Walk(int id, int depth)
                {
                    if (!visited.Add(id))
                    {
                        return;
                    }

                    var row = byId[id];
                    articles.Add(new ArticleBulkTrashPreviewItemDto
                    {
                        Id = id, Title = row.Title, ParentArticleId = row.ParentArticleId, Depth = depth, Selected = selected.Contains(id),
                    });
                    subtree.Add(id);
                    foreach (var child in children[id].Where(child => Goes(child.Id)))
                    {
                        Walk(child.Id, depth + 1);
                    }
                }

                Walk(root, 0);
                if (withChildren)
                {
                    steps.Add(new BulkTrashStep(root, subtree.Where(selected.Contains).ToList()));
                }
                else
                {
                    // Children before parents, so each parent has no children left when its turn comes.
                    var bottomUp = new List<int>();
                    CollectBottomUp(root, children, new HashSet<int>(), bottomUp);
                    steps.AddRange(bottomUp.Where(id => subtree.Contains(id)).Select(id => new BulkTrashStep(id, [id])));
                }
            }

            return new BulkTrashPlan(articles, refused, steps);
        }

        /// <summary>The trash, most recently trashed first.</summary>
        public async Task<List<ArticleTrashItemDto>> GetTrashAsync(CancellationToken cancellationToken = default)
        {
            var rows = await _articleRepository.GetTrashRowsAsync(cancellationToken);
            var together = TrashedTogetherLookup(rows);
            return rows
                .Select(row => new ArticleTrashItemDto
                {
                    Id = row.Id,
                    Title = row.Title,
                    Slug = row.Slug,
                    Locale = row.Locale,
                    Status = row.Status,
                    DeletedAt = row.DeletedAt,
                    DeletedByDisplayName = row.DeletedByDisplayName,
                    ParentArticleId = row.ParentArticleId,
                    ParentTitle = row.ParentTitle,
                    ParentInTrash = row.ParentInTrash,
                    TrashedWithCount = TrashedTogether(row.Id, together).Count - 1,
                    PurgeAt = row.DeletedAt + _trashRetention,
                })
                .ToList();
        }

        /// <summary>
        /// The trashed children of each trashed article that went to the trash in the same operation as
        /// their parent: the same <see cref="Article.DeletedAt"/> (#355).
        /// </summary>
        private static ILookup<int, int> TrashedTogetherLookup(IEnumerable<ArticleTrashRow> rows)
        {
            var deletedAt = rows.ToDictionary(row => row.Id, row => row.DeletedAt);
            return rows
                .Where(row => row.ParentArticleId is int parentId
                    && deletedAt.TryGetValue(parentId, out var parentDeletedAt) && parentDeletedAt == row.DeletedAt)
                .ToLookup(row => row.ParentArticleId!.Value, row => row.Id);
        }

        /// <summary><paramref name="id"/> and the descendants trashed together with it, parents before children.</summary>
        private static List<int> TrashedTogether(int id, ILookup<int, int> together)
        {
            var order = new List<int>();
            var seen = new HashSet<int>();
            var queue = new Queue<int>([id]);
            while (queue.TryDequeue(out var next))
            {
                if (!seen.Add(next))
                {
                    continue;
                }

                order.Add(next);
                foreach (var child in together[next])
                {
                    queue.Enqueue(child);
                }
            }

            return order;
        }

        /// <summary>
        /// Takes the article out of the trash together with the descendants that were trashed with it —
        /// by one bulk delete or one subtree delete, so the same <see cref="Article.DeletedAt"/> — in one
        /// save (#355; owner decision in #198: a whole subtree in one click). The article goes last among
        /// its parent's children, the descendants keep their places under it; descendants trashed by an
        /// earlier, separate delete stay in the trash. Each restored article gets its own audit entry.
        /// </summary>
        /// <returns>How many articles came back, the article included.</returns>
        /// <exception cref="NotFoundException"><c>article_not_in_trash</c>: no such article in the trash.</exception>
        /// <exception cref="ValidationException"><c>article_parent_in_trash</c>: its parent is in the trash; restore that first.</exception>
        public async Task<int> RestoreSubtreeAsync(int id, int? restoredById)
        {
            var article = await _articleRepository.GetTrashedAsync(id)
                ?? throw new NotFoundException(AppErrors.ArticleNotInTrash);
            if (article.ParentArticleId is int parentId && await _articleRepository.IsTrashedAsync(parentId))
            {
                throw new ValidationException(AppErrors.ArticleParentInTrash);
            }

            var ids = TrashedTogether(id, TrashedTogetherLookup(await _articleRepository.GetTrashRowsAsync()));
            var tracked = (await _articleRepository.GetTrashedByIdsAsync(ids)).ToDictionary(entry => entry.Id);
            article.Order = await _articleRepository.GetNextSiblingOrderAsync(article.ParentArticleId);
            var restored = new List<Article>();
            foreach (var articleId in ids)
            {
                if (tracked.TryGetValue(articleId, out var entry))
                {
                    entry.DeletedAt = null;
                    entry.DeletedById = null;
                    AddAuditEntry(AuditAction.ArticleRestored, entry, restoredById);
                    restored.Add(entry);
                }
            }

            await _articleRepository.SaveChangesAsync();
            foreach (var entry in restored.Where(entry => entry.Status == ArticleStatus.Published))
            {
                _searchEngines.ArticleChanged(entry.Locale, entry.Slug);
            }

            return restored.Count;
        }

        /// <summary>
        /// Purges every article that has been in the trash longer than <paramref name="retention"/> (#355;
        /// owner decision in #198: 7 days), children before parents, each in its own save through
        /// <see cref="PurgeAsync"/> with no actor in the audit log. One that fails is skipped and tried
        /// again on the next run.
        /// </summary>
        public async Task<ArticleTrashPurgeRun> PurgeExpiredAsync(TimeSpan retention, CancellationToken cancellationToken = default)
        {
            var cutoff = _clock.GetUtcNow().UtcDateTime - retention;
            var rows = await _articleRepository.GetTrashRowsAsync(cancellationToken);
            var parentOf = rows.ToDictionary(row => row.Id, row => row.ParentArticleId);
            int Depth(int id)
            {
                var depth = 0;
                var seen = new HashSet<int> { id };
                for (var parent = parentOf[id]; parent is int parentId && parentOf.ContainsKey(parentId) && seen.Add(parentId);
                    parent = parentOf[parentId])
                {
                    depth++;
                }

                return depth;
            }

            var expired = rows.Where(row => row.DeletedAt <= cutoff)
                .OrderByDescending(row => Depth(row.Id))
                .ThenBy(row => row.DeletedAt)
                .ThenBy(row => row.Id)
                .Select(row => row.Id)
                .ToList();
            int purged = 0, failed = 0;
            Exception? firstError = null;
            foreach (var id in expired)
            {
                cancellationToken.ThrowIfCancellationRequested();
                try
                {
                    await PurgeAsync(id, purgedById: null);
                    purged++;
                }
                catch (Exception error) when (!cancellationToken.IsCancellationRequested)
                {
                    // Drop the failed purge, so the next article's save does not try it again.
                    _articleRepository.ClearTracking();
                    firstError ??= error;
                    failed++;
                }
            }

            return new ArticleTrashPurgeRun(purged, failed, firstError);
        }

        /// <summary>
        /// Takes the article out of the trash with the status, slug and content it had, last among the
        /// children of its parent (or of the root, when the parent was purged meanwhile).
        /// </summary>
        /// <exception cref="NotFoundException"><c>article_not_in_trash</c>: no such article in the trash.</exception>
        /// <exception cref="ValidationException"><c>article_parent_in_trash</c>: its parent is in the trash; restore that first.</exception>
        /// <param name="restoredById">The user restoring it, recorded in the audit log (U-09, #135).</param>
        public async Task RestoreAsync(int id, int? restoredById)
        {
            var article = await _articleRepository.GetTrashedAsync(id)
                ?? throw new NotFoundException(AppErrors.ArticleNotInTrash);
            if (article.ParentArticleId is int parentId && await _articleRepository.IsTrashedAsync(parentId))
            {
                throw new ValidationException(AppErrors.ArticleParentInTrash);
            }

            article.Order = await _articleRepository.GetNextSiblingOrderAsync(article.ParentArticleId);
            article.DeletedAt = null;
            article.DeletedById = null;
            AddAuditEntry(AuditAction.ArticleRestored, article, restoredById);
            await _articleRepository.SaveChangesAsync();
            if (article.Status == ArticleStatus.Published)
            {
                _searchEngines.ArticleChanged(article.Locale, article.Slug);
            }
        }

        /// <summary>
        /// Deletes a trashed article for good, with its content, revisions and drafts. If it was ever
        /// published, its current and old slugs are kept as tombstones, so their URLs answer 410 Gone
        /// rather than 404 (O-07, #58). Its children still in the trash move to the root, so they can
        /// be restored on their own. Files it used are left to the upload cleanup.
        /// </summary>
        /// <exception cref="NotFoundException"><c>article_not_in_trash</c>: no such article in the trash.</exception>
        /// <param name="purgedById">The user purging it, recorded in the audit log (U-09, #135).</param>
        public async Task PurgeAsync(int id, int? purgedById)
        {
            var article = await _articleRepository.GetTrashedAsync(id)
                ?? throw new NotFoundException(AppErrors.ArticleNotInTrash);

            foreach (var child in await _articleRepository.GetTrashedChildrenAsync(id))
            {
                child.ParentArticleId = null;
            }

            if (article.PublishedAt is not null)
            {
                var redirects = await _articleRepository.GetSlugRedirectsAsync(article.Id);
                var slugs = redirects.Select(redirect => redirect.Slug)
                    .Append(article.Slug)
                    .Where(slug => !string.IsNullOrEmpty(slug))
                    .Distinct()
                    .ToList();
                await _articleRepository.AddDeletedSlugsAsync(article.Locale, slugs, _clock.GetUtcNow().UtcDateTime);
            }

            AddAuditEntry(AuditAction.ArticlePurged, article, purgedById);
            await _articleRepository.DeleteAsync(article);
            await _articleRepository.SaveChangesAsync();
        }

        /// <summary>Adds an audit log entry (U-09, #135) for an action on <paramref name="article"/> to the coming save.</summary>
        private void AddAuditEntry(AuditAction action, Article article, int? actorId) => _auditLog.Add(new AuditLogEntry
        {
            OccurredAt = _clock.GetUtcNow().UtcDateTime,
            ActorId = actorId,
            Action = action,
            ArticleId = article.Id,
            ArticleTitle = article.Title,
        });
    }
}
