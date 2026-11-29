using Mktba.Api.Infrastructure;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Application.Services;

namespace Mktba.Api.Endpoints
{
    public static class ParagraphEndpoints
    {
        public static IEndpointRouteBuilder MapParagraphEndpoints(this IEndpointRouteBuilder builder)
        {
            var group = builder.MapGroup("/paragraph").WithTags("Paragraphs");

            group.MapGet("/", async (ParagraphService service) =>
            {
                var paragraphs = await service.GetAllAsync();
                return Results.Ok(paragraphs);
            }).Produces<List<ParagraphReadDto>>().RequireAuthorization(Policies.CanEditAnyArticle);

            group.MapGet("/{id}", async (int id, ParagraphService service) =>
            {
                var paragraph = await service.GetByIdAsync(id);
                return paragraph is not null
                    ? Results.Ok(paragraph)
                    : ApiProblemResults.Problem(StatusCodes.Status404NotFound, AppErrors.ParagraphNotFound);
            }).Produces<ParagraphReadDto>().ProducesApiProblem(StatusCodes.Status404NotFound).RequireAuthorization(Policies.CanEditAnyArticle);

            // #188: no writes here — paragraphs change only through the content save
            // (POST /articles/content, PUT /articles/{id}/content), which writes a revision.

            return builder;
        }
    }
}
