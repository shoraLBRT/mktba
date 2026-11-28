using System.Security.Claims;
using Mktba.Api.Infrastructure;
using Mktba.Application.DTOs;
using Mktba.Application.Services;

namespace Mktba.Api.Endpoints;

public static class UserEndpoints
{
    public static IEndpointRouteBuilder MapUserEndpoints(this IEndpointRouteBuilder builder)
    {
        var group = builder.MapGroup("/users").WithTags("Users").RequireAuthorization(Policies.CanManageUsers);

        group.MapGet("/", async (ArticleAuthorshipService service) => Results.Ok(await service.ListUsersAsync()))
            .WithSummary("Every user with their role, sign-up date and block, for choosing article authors and managing users. Admin only: it lists emails.")
            .Produces<List<UserSummaryDto>>();

        group.MapPut("/{id:int}/role", async (int id, UserRoleUpdateDto dto, ClaimsPrincipal user, UserAdminService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.ChangeRoleAsync(id, dto.Role, user.GetUserId(), cancellationToken)))
            .WithSummary("Gives a user another role; it applies from their next request.")
            .WithDescription("Answers 400 last_admin_demotion when the user is the last admin who is not blocked, 404 user_not_found for an unknown user.")
            .Produces<UserSummaryDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound);

        group.MapPost("/{id:int}/block", async (int id, ClaimsPrincipal user, UserAdminService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.BlockAsync(id, user.GetUserId(), cancellationToken)))
            .WithSummary("Blocks a user: they cannot sign in, and every session they had ends at once. Blocking again changes nothing.")
            .WithDescription("Logged as UserBlocked. Answers 400 user_block_self or last_admin_block, 404 user_not_found.")
            .Produces<UserSummaryDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound);

        group.MapPost("/{id:int}/unblock", async (int id, ClaimsPrincipal user, UserAdminService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.UnblockAsync(id, user.GetUserId(), cancellationToken)))
            .WithSummary("Lifts a user's block, so they may sign in again. Unblocking a user who is not blocked changes nothing.")
            .WithDescription("Logged as UserUnblocked. Answers 404 user_not_found.")
            .Produces<UserSummaryDto>()
            .ProducesApiProblem(StatusCodes.Status404NotFound);

        return builder;
    }
}
