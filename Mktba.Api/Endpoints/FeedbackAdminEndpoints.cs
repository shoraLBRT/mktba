using System.Security.Claims;
using Mktba.Api.Infrastructure;
using Mktba.Application.DTOs;
using Mktba.Application.Services.Feedback;
using Mktba.Domain.Entities;

namespace Mktba.Api.Endpoints;

/// <summary>
/// The admin's feedback inbox (F-04, #163). Policy <see cref="Policies.CanConfigure"/> (Admin): a
/// message carries the visitor's contact, which is personal data, so only admins see it.
/// </summary>
public static class FeedbackAdminEndpoints
{
    public static IEndpointRouteBuilder MapFeedbackAdminEndpoints(this IEndpointRouteBuilder builder)
    {
        var group = builder.MapGroup("/admin/feedback").WithTags("Admin").RequireAuthorization(Policies.CanConfigure);

        group.MapGet(string.Empty, async (
                FeedbackType? type,
                FeedbackStatusFilter? status,
                DateOnly? from,
                DateOnly? to,
                string? q,
                int? page,
                int? pageSize,
                FeedbackAdminService service,
                CancellationToken cancellationToken) =>
                Results.Ok(await service.ListAsync(type, status, from, to, q, page ?? 1, pageSize ?? FeedbackAdminService.DefaultPageSize, cancellationToken)))
            .WithSummary("Visitors' feedback, newest first (F-04, #163).")
            .WithDescription(
                "Filters: type (ArticleError, SiteProblem, Idea); status (Pending and Failed: no issue yet; Open, Closed, "
                + "Missing: the GitHub issue's state as the worker last read it, a delivered message not read yet counts as Open); "
                + "from and to (days, UTC, both included); q (in the text and the contact; a number also finds that message). "
                + "Page size 50 by default, at most 100. The list says whether a contact was left, not what it is.")
            .Produces<FeedbackPageDto>();

        group.MapGet("/{id:int}", async (int id, FeedbackAdminService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.GetAsync(id, cancellationToken)))
            .WithSummary("One feedback message with its contact, its GitHub issue and the answers sent (F-04, #163).")
            .WithDescription("The contact is personal data: it is shown only here and never sent to GitHub. 404 feedback_not_found.")
            .Produces<FeedbackDetailDto>()
            .ProducesApiProblem(StatusCodes.Status404NotFound);

        group.MapPost("/{id:int}/replies", async (
                int id,
                FeedbackReplyCreateDto request,
                ClaimsPrincipal user,
                FeedbackAdminService service,
                CancellationToken cancellationToken) =>
                Results.Accepted(value: await service.ReplyAsync(id, request, user.GetUserId(), cancellationToken)))
            .WithSummary("Answers the visitor by email at the contact they left (F-04, #163).")
            .WithDescription(
                "The answer is queued and sent in the background with retries; its state is in the message's replies. "
                + "Audit-logged (FeedbackReplied, the message's number only). 400 feedback_reply_text_required, "
                + "feedback_reply_text_too_long; 404 feedback_not_found; 409 feedback_contact_not_email when the contact "
                + "is missing or is not one email address (contact the visitor by hand).")
            .Produces<FeedbackReplyDto>(StatusCodes.Status202Accepted)
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status404NotFound, StatusCodes.Status409Conflict);

        return builder;
    }
}
