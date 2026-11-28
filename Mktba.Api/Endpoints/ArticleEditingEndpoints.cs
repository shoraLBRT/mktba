using System.Security.Claims;
using Mktba.Api.Infrastructure;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Services;

namespace Mktba.Api.Endpoints
{
    /// <summary>
    /// Who else has an article open in the editor (E-16, #146): the editor reports itself and gets
    /// the others back, to warn its user. Nothing is locked; a stale save is refused by the version
    /// check of the content save instead.
    /// </summary>
    public static class ArticleEditingEndpoints
    {
        private const string Description =
            "An open editor sends PUT every heartbeatSeconds (30 s) and DELETE when it closes; a report older "
            + "than 90 s counts as gone. Kept in the API's memory: a restart forgets everyone until their next report.";

        public static IEndpointRouteBuilder MapArticleEditingEndpoints(this IEndpointRouteBuilder builder)
        {
            var group = builder.MapGroup("/articles").WithTags("ArticleEditing").RequireAuthorization(Policies.CanEditArticles);

            group.MapPut("/{id:int}/editing", async (int id, ClaimsPrincipal user, ArticleEditingService service, CancellationToken cancellationToken) =>
                    user.GetUserId() is int userId
                        ? Results.Ok(await service.ReportAsync(id, userId, cancellationToken))
                        : Unauthorized())
                .WithSummary("Reports that the caller has the article open in the editor; answers who else has it open.")
                .WithDescription(Description)
                .Produces<ArticleEditingDto>()
                .ProducesApiProblem(StatusCodes.Status404NotFound)
                .RequireArticleAccess(ArticleOperationRequirement.Edit);

            group.MapDelete("/{id:int}/editing", (int id, ClaimsPrincipal user, ArticleEditingService service) =>
                {
                    if (user.GetUserId() is not int userId) return Unauthorized();
                    service.Leave(id, userId);
                    return Results.NoContent();
                })
                .WithSummary("Reports that the caller closed the article's editor; 204 also when there was no report.")
                .WithDescription(Description)
                .Produces(StatusCodes.Status204NoContent)
                .ProducesApiProblem(StatusCodes.Status404NotFound)
                .RequireArticleAccess(ArticleOperationRequirement.Edit);

            return builder;
        }

        private static IResult Unauthorized() => ApiProblemResults.Problem(StatusCodes.Status401Unauthorized, AppErrors.Unauthorized);
    }
}
