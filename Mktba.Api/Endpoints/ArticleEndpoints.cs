using System.Security.Claims;
using Mktba.Api.Infrastructure;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Services;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Api.Endpoints
{
    public static class ArticleEndpoints
    {
        public static IEndpointRouteBuilder MapArticleEndpoints(this IEndpointRouteBuilder builder)
        {
            var group = builder.MapGroup("/articles").WithTags("Articles");

            group.MapGet("/", async (ClaimsPrincipal user, ArticleService service) =>
            {
                var articles = await service.GetAllAsync(user.ToArticleViewer());
                return Results.Ok(articles);
            })
            .WithSummary("Every article the caller may see, with its content.")
            .WithDescription("For scripts of authors and admins. Loads all the texts at once, so it is not public: readers have the tree, the lists and the search.")
            .Produces<List<ArticleReadDto>>()
            .RequireAuthorization(Policies.CanEditArticles);

            group.MapGet("/admin-list", async (
                ClaimsPrincipal user,
                ArticleService service,
                string? search,
                ArticleStatus? status,
                int? authorId,
                string? tag,
                string? locale,
                ArticleListSort? sort,
                SortDirection? dir,
                int? page,
                int? pageSize,
                bool? mine) =>
                Results.Ok(await service.GetListAsync(
                    new ArticleListQuery(
                        search, status, authorId, tag, locale,
                        sort ?? ArticleListSort.UpdatedAt, dir ?? SortDirection.Desc,
                        page ?? 1, pageSize ?? ArticleService.DefaultPageSize, mine ?? false),
                    user.ToArticleViewer())))
            .WithSummary("One page of the admin article list, filtered and sorted.")
            .WithDescription(
                "Lists the articles the caller may see (an author: Published ones plus their own), without "
                + "their content. search matches the title or slug case-insensitively; status, authorId, tag "
                + "(one whole tag) and locale filter exactly; mine=true keeps only the articles the caller writes or co-writes. "
                + "Each item gives lastStatusChange (the latest move and its comment) when the caller may edit the article. sort is UpdatedAt (default), CreatedAt, "
                + "PublishedAt (never-published last), Title or Status (workflow order); dir is Desc (default) "
                + "or Asc; enum values are case-sensitive names. page is 1-based; pageSize defaults to 20 and is kept within 1 to 100.")
            .Produces<ArticleListPageDto>()
            .RequireAuthorization(Policies.CanEditArticles);

            group.MapGet("/summary", async (ClaimsPrincipal user, ArticleService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.GetSummaryAsync(user.ToArticleViewer(), cancellationToken)))
            .WithSummary("Article counts for the admin dashboard.")
            .WithDescription(
                "Counts the articles the caller may see (an author: Published ones plus their own): the total, "
                + "those with content (an opinion, an infobox or a summary, the rule of hasContent) and without, "
                + "and the number in each status. Counted in the database; no article content is loaded.")
            .Produces<ArticleSummaryDto>()
            .RequireAuthorization(Policies.CanEditArticles);

            group.MapPost("/bulk/status", async (ArticleBulkStatusDto dto, ClaimsPrincipal user, ArticleService service, ArticleAccessGuard guard) =>
            {
                var ids = dto.Ids.Distinct().ToList();
                if (ids.Count > ArticleService.MaxPageSize)
                {
                    return ApiProblemResults.Problem(StatusCodes.Status400BadRequest, AppErrors.ArticleBulkTooMany(ArticleService.MaxPageSize));
                }

                var result = new ArticleBulkResultDto();
                foreach (var id in ids)
                {
                    result.Results.Add(await ChangeStatusOfOneAsync(id, dto.Status, user, service, guard));
                }

                return Results.Ok(result);
            })
            .WithSummary("Moves several articles to one status, each checked like a single move.")
            .WithDescription(
                "Applies POST /articles/{id}/status to each id in turn and saves each move on its own, so "
                + "some may succeed while others fail. Each result carries ok, or the error code the single "
                + "move would answer: article_not_found, forbidden or article_status_transition_invalid. "
                + "More than 100 distinct ids answers 400 article_bulk_too_many.")
            .Produces<ArticleBulkResultDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest)
            .RequireAuthorization(Policies.CanEditArticles);

            group.MapPost("/bulk/trash/preview", async (ArticleBulkTrashDto dto, ArticleService service, CancellationToken cancellationToken) =>
            {
                var ids = dto.Ids.Distinct().ToList();
                return ids.Count > ArticleService.MaxPageSize
                    ? ApiProblemResults.Problem(StatusCodes.Status400BadRequest, AppErrors.ArticleBulkTooMany(ArticleService.MaxPageSize))
                    : Results.Ok(await service.PreviewBulkTrashAsync(ids, dto.WithChildren, cancellationToken));
            })
            .WithSummary("What moving the selected articles to the trash would do, without doing it.")
            .WithDescription(
                "Lists every article POST /articles/bulk/trash would take — each selected article followed by "
                + "the descendants that go with it, in tree order — and the selected ids it would refuse "
                + "(article_not_found, article_has_children). The admin's confirmation shows these numbers. "
                + "More than 100 distinct ids answers 400 article_bulk_too_many.")
            .Produces<ArticleBulkTrashPreviewDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest)
            .RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapPost("/bulk/trash", async (ArticleBulkTrashDto dto, ClaimsPrincipal user, ArticleService service) =>
            {
                var ids = dto.Ids.Distinct().ToList();
                return ids.Count > ArticleService.MaxPageSize
                    ? ApiProblemResults.Problem(StatusCodes.Status400BadRequest, AppErrors.ArticleBulkTooMany(ArticleService.MaxPageSize))
                    : Results.Ok(await service.BulkMoveToTrashAsync(ids, dto.WithChildren, user.GetUserId()));
            })
            .WithSummary("Moves several articles to the trash, each like DELETE /articles/{id}.")
            .WithDescription(
                "Nothing is deleted for good: the articles go to the trash, as with a single delete. Without "
                + "withChildren, each article is trashed on its own, children before parents, so a parent whose "
                + "children are all selected goes too, and one that keeps a child outside the selection is "
                + "refused with article_has_children. With withChildren, each selected article goes with its "
                + "whole subtree in one save (all or nothing per subtree); a selected descendant shares its "
                + "ancestor's result. Each result carries ok, or article_not_found / article_has_children. "
                + "More than 100 distinct ids answers 400 article_bulk_too_many.")
            .Produces<ArticleBulkResultDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest)
            .RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapGet("/sitemap", async (SitemapService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.GetArticlesAsync(cancellationToken)))
            .WithDescription(
                "Every article search engines are pointed at: Published, not noindex, and not under a "
                + "non-Published parent. The same list for every caller; no content.")
            .Produces<List<SitemapArticleDto>>();

            group.MapGet("/recent", async (string? locale, int? limit, RecentArticlesService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.GetAsync(locale, limit ?? RecentArticlesService.DefaultLimit, cancellationToken)))
            .WithSummary("The newest and the most recently updated articles, for the home page.")
            .WithDescription(
                "Two lists of articles a reader can open: Published, not under a non-Published parent, and "
                + "not empty stubs. new is ordered by publishedAt, updated holds the articles saved after "
                + "they were published, ordered by updatedAt; both latest first. The same lists for every "
                + "caller; no content. locale defaults to ru (an unsupported one answers 400 "
                + "locale_unsupported); limit is the size of each list, 6 by default, kept within 1 to 20.")
            .Produces<RecentArticlesDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest);

            group.MapGet("/feed", async (string? locale, ArticleFeedService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.GetAsync(locale, cancellationToken)))
            .WithSummary("The articles of a language's Atom feed: the newest and the most recently updated.")
            .WithDescription(
                "Up to 20 articles a reader can open (the rule of /articles/recent: Published, not under a "
                + "non-Published parent, not empty stubs), ordered by their latest change (updatedAt, or "
                + "publishedAt when later), latest first; with the description (SEO description, summary or "
                + "an excerpt of the first paragraph) and the display names of the people credited. The same "
                + "list for every caller. locale defaults to ru (an unsupported one answers 400 locale_unsupported).")
            .Produces<List<ArticleFeedEntryDto>>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest);

            group.MapGet("/popular", async (string? locale, int? limit, PopularArticlesService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.GetAsync(locale, limit ?? PopularArticlesService.DefaultLimit, cancellationToken)))
            .WithSummary("The most viewed articles of the last 30 days, for the home page.")
            .WithDescription(
                "Articles a reader can open (Published, not under a non-Published parent, not empty stubs) "
                + "with the most views over the last 30 UTC days, today included, counted from the daily "
                + "analytics summaries; an article with no view is not listed. No view counts and no content; "
                + "the same list for every caller. locale defaults to ru (an unsupported one answers 400 "
                + "locale_unsupported); limit is the size of the list, 6 by default, kept within 1 to 20.")
            .Produces<PopularArticlesDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest);

            group.MapGet("/{id:int}", async (int id, ClaimsPrincipal user, ArticleService service) =>
            {
                var article = await service.GetByIdAsync(id, user.ToArticleViewer());
                return article is not null
                    ? Results.Ok(article)
                    : ApiProblemResults.Problem(StatusCodes.Status404NotFound, AppErrors.ArticleNotFound);
            }).Produces<ArticleReadDto>().ProducesApiProblem(StatusCodes.Status404NotFound);

            // #188: an article is created and renamed only through the content save
            // (POST /articles/content, PUT /articles/{id}/content), which writes a revision.

            group.MapPost("/{id:int}/status", async (int id, ArticleStatusChangeDto dto, ClaimsPrincipal user, ArticleService service, ArticleAccessGuard guard) =>
                await guard.CheckAsync(user, id, ArticleOperationRequirement.ChangeStatus(dto.Status))
                ?? Results.Ok(await service.ChangeStatusAsync(id, dto.Status, user.ToArticleViewer(), user.GetUserId(), dto.Comment)))
            .WithSummary("Moves an article to another status.")
            .WithDescription(
                "Allowed: Draft → InReview, InReview → Published, InReview → Draft, Published → Archived, "
                + "Archived → Draft. Any other move answers 400 article_status_transition_invalid. Admins "
                + "make every move; an author only Draft → InReview and InReview → Draft on an article they "
                + "wrote or co-author, anything else answers 403 forbidden (404 article_not_found for "
                + "someone else's draft). The optional comment (trimmed, at most 2000 characters, else 400 "
                + "article_status_comment_too_long) is kept with the move in the article's status log, such as "
                + "a reviewer's reason for returning the article; the answer's lastStatusChange is that move.")
            .Produces<ArticleReadDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status403Forbidden, StatusCodes.Status404NotFound)
            .RequireAuthorization(Policies.CanEditArticles);

            group.MapGet("/review-queue", async (string? locale, ArticleService service) =>
                Results.Ok(await service.GetReviewQueueAsync(locale)))
            .WithSummary("The moderation queue: every article waiting for review.")
            .WithDescription(
                "Lists the InReview articles, submitted longest ago first, without content. Each gives the "
                + "newest revision (what approval publishes) and the revision last published, if any, so the "
                + "two can be compared through GET /articles/{id}/revisions/compare. locale filters to one "
                + "language (an unsupported one answers 400 locale_unsupported); without it every language is listed. "
                + "Approve or return through POST /articles/{id}/status. An item with isEditOfPublished is an "
                + "edit of a Published article (A-04b, #253): readers keep the published revision meanwhile; "
                + "approve or return it through POST /articles/{id}/pending-edit/approve or /return.")
            .Produces<List<ReviewQueueItemDto>>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest)
            .RequireAuthorization(Policies.CanReviewArticles);

            group.MapPost("/{id:int}/pending-edit/approve", async (int id, ArticlePendingEditDecisionDto dto, ClaimsPrincipal user, ArticleService service) =>
                Results.Ok(await service.DecidePendingEditAsync(id, approve: true, dto.RevisionNumber, user.ToArticleViewer(), user.GetUserId(), dto.Comment)))
            .WithSummary("Publishes the edit of a Published article waiting for review.")
            .WithDescription(
                "A-04b (#253): readers are served revisionNumber from now on — it must be the newest revision, "
                + "else 409 article_pending_edit_changed. 404 article_pending_edit_not_found when the article "
                + "has no edit waiting for review; 400 when the revision no longer fits (e.g. its slug was taken "
                + "since). The optional comment (at most 2000 characters) is kept in the status log.")
            .Produces<ArticleReadDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound, StatusCodes.Status409Conflict)
            .RequireAuthorization(Policies.CanReviewArticles);

            group.MapPost("/{id:int}/pending-edit/return", async (int id, ArticlePendingEditDecisionDto dto, ClaimsPrincipal user, ArticleService service) =>
                Results.Ok(await service.DecidePendingEditAsync(id, approve: false, dto.RevisionNumber, user.ToArticleViewer(), user.GetUserId(), dto.Comment)))
            .WithSummary("Returns the edit of a Published article to its author.")
            .WithDescription(
                "A-04b (#253): readers stay on the published revision; the edit leaves the queue until its "
                + "author saves again, and the editor shows the comment. revisionNumber must be the newest "
                + "revision (409 article_pending_edit_changed); 404 article_pending_edit_not_found when there "
                + "is no edit waiting for review or it was already returned.")
            .Produces<ArticleReadDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound, StatusCodes.Status409Conflict)
            .RequireAuthorization(Policies.CanReviewArticles);

            group.MapPost("/{id:int}/move", async (int id, ArticleMoveDto dto, ArticleService service) =>
                Results.Ok(await service.MoveAsync(id, dto)))
            .WithSummary("Moves an article to another parent and/or position among its siblings.")
            .WithDescription(
                "Places the article at the 0-based index among the new parent's other children (null or "
                + "past the end appends) and renumbers both sibling lists. Answers 400 article_parent_not_found "
                + "for an unknown parent and 400 article_move_cycle for the article itself or a descendant. "
                + "Writes no revision and does not change UpdatedAt.")
            .Produces<ArticleReadDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound)
            .RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapGet("/{id:int}/authors", async (int id, ArticleAuthorshipService service) =>
                Results.Ok(await service.GetAsync(id)))
            .WithSummary("The article's author and co-authors.")
            .Produces<ArticleAuthorsDto>()
            .ProducesApiProblem(StatusCodes.Status404NotFound)
            .RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapPut("/{id:int}/authors", async (int id, ArticleAuthorsDto dto, ArticleAuthorshipService service) =>
                Results.Ok(await service.SetAsync(id, dto)))
            .WithSummary("Replaces the article's author and co-authors.")
            .WithDescription(
                "Duplicate co-author ids are ignored. Answers 400 user_not_found for an unknown user and "
                + "400 article_coauthor_is_author when the author is also listed as co-author.")
            .Produces<ArticleAuthorsDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound)
            .RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapDelete("/{id:int}", async (int id, ClaimsPrincipal user, ArticleService service) =>
            {
                await service.MoveToTrashAsync(id, user.GetUserId());
                return Results.NoContent();
            })
            .WithSummary("Moves the article to the trash.")
            .WithDescription(
                "The article disappears from the site, the tree, search and every list; its slug stays reserved "
                + "and its content, revisions, drafts and files are kept. If it had been published, reading it by "
                + "slug answers 410 article_gone. Answers 400 article_has_children while it has children outside "
                + "the trash, 404 article_not_found when there is no such article outside the trash.")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound)
            .RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapGet("/trash", async (ArticleService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.GetTrashAsync(cancellationToken)))
            .WithSummary("The trashed articles, most recently trashed first.")
            .Produces<List<ArticleTrashItemDto>>()
            .RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapPost("/trash/{id:int}/restore", async (int id, ClaimsPrincipal user, ArticleService service, bool withChildren = false) =>
            {
                if (withChildren)
                {
                    await service.RestoreSubtreeAsync(id, user.GetUserId());
                }
                else
                {
                    await service.RestoreAsync(id, user.GetUserId());
                }

                return Results.NoContent();
            })
            .WithSummary("Takes the article out of the trash.")
            .WithDescription(
                "It comes back with the status, slug and content it had, last among its parent's children (the "
                + "root's, when the parent was purged). With withChildren=true the descendants trashed in the same "
                + "delete (trashedWithCount) come back with it in one transaction, keeping their places. Answers 400 "
                + "article_parent_in_trash while the parent is in the trash, 404 article_not_in_trash when the "
                + "article is not there.")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound)
            .RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapDelete("/trash/{id:int}", async (int id, ClaimsPrincipal user, ArticleService service) =>
            {
                await service.PurgeAsync(id, user.GetUserId());
                return Results.NoContent();
            })
            .WithSummary("Deletes a trashed article for good.")
            .WithDescription(
                "Removes it with its content, revisions and drafts; this cannot be undone. If it was ever "
                + "published, its current and old slugs are recorded, so reading them by slug answers 410 "
                + "article_gone until another article takes the slug. Its children still in the trash move to "
                + "the root. Answers 404 article_not_in_trash when the article is not in the trash.")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesApiProblem(StatusCodes.Status404NotFound)
            .RequireAuthorization(Policies.CanEditAnyArticle);

            return builder;
        }

        private static async Task<ArticleBulkItemResultDto> ChangeStatusOfOneAsync(
            int id, ArticleStatus target, ClaimsPrincipal user, ArticleService service, ArticleAccessGuard guard)
        {
            if (await guard.FindRefusalAsync(user, id, ArticleOperationRequirement.ChangeStatus(target)) is { } refusal)
            {
                return new ArticleBulkItemResultDto { Id = id, Ok = false, Code = refusal.Error.Code };
            }

            try
            {
                await service.ChangeStatusAsync(id, target, user.ToArticleViewer(), user.GetUserId());
                return new ArticleBulkItemResultDto { Id = id, Ok = true };
            }
            catch (AppException failure)
            {
                return new ArticleBulkItemResultDto { Id = id, Ok = false, Code = failure.Error.Code };
            }
        }
    }
}
