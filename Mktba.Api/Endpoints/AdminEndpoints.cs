using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Mktba.Api.Infrastructure;
using Mktba.Application.DTOs;
using Mktba.Application.Services;

namespace Mktba.Api.Endpoints;

public static class AdminEndpoints
{
    public static IEndpointRouteBuilder MapAdminEndpoints(this IEndpointRouteBuilder builder)
    {
        var group = builder.MapGroup("/admin").WithTags("Admin").RequireAuthorization(Policies.CanConfigure);

        group.MapPost("/cleanup", async (ClaimsPrincipal user, AdminService service, CancellationToken cancellationToken) =>
        {
            var result = await service.CleanupDemoDataAsync(user.GetUserId(), cancellationToken);
            return Results.Ok(result);
        }).Produces<AdminCleanupResultDto>();

        group.MapGet("/ai-settings", async (AdminService service, CancellationToken cancellationToken) =>
        {
            var result = await service.GetAiSettingsAsync(cancellationToken);
            return Results.Ok(result);
        }).Produces<AiProviderSettingsDto>();

        group.MapPut("/ai-settings", async (
            UpdateAiProviderSettingsDto request,
            AdminService service,
            CancellationToken cancellationToken) =>
        {
            var result = await service.UpdateAiSettingsAsync(request, cancellationToken);
            return result.IsSuccess
                ? Results.Ok(result.Value)
                : ApiProblemResults.Problem(StatusCodes.Status400BadRequest, result.Error!);
        }).Produces<AiProviderSettingsDto>().ProducesApiProblem(StatusCodes.Status400BadRequest);

        group.MapDelete("/ai-settings", async (AdminService service, CancellationToken cancellationToken) =>
        {
            var result = await service.ResetAiSettingsAsync(cancellationToken);
            return Results.Ok(result);
        }).Produces<AiProviderSettingsDto>();

        group.MapGet("/site-settings", async (SiteSettingsService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.GetAsync(cancellationToken)))
            .WithSummary("The site's settings: name, description, Metrika counter, verification codes, robots.txt additions (A-08, #149).")
            .Produces<SiteSettingsDto>();

        group.MapPut("/site-settings", async (
                SiteSettingsDto request,
                ClaimsPrincipal user,
                SiteSettingsService service,
                CancellationToken cancellationToken) =>
                Results.Ok(await service.UpdateAsync(request, user.GetUserId(), cancellationToken)))
            .WithSummary("Replaces the site's settings; a blank value keeps the deployment's default (A-08, #149).")
            .WithDescription(
                "Only plain validated values, never script or HTML. Answers 400 site_name_invalid, site_description_invalid, "
                + "metrika_counter_invalid, site_verification_invalid, robots_rule_invalid or robots_rules_too_many. "
                + "Every changed setting is an entry of the audit log (SiteSettingChanged). The SSR server caches the "
                + "settings for up to a minute.")
            .Produces<SiteSettingsDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest);

        group.MapPost("/ai-style", async (
            AiStyleRequestDto request,
            AdminService service,
            CancellationToken cancellationToken) =>
        {
            var result = await service.StyleMarkdownAsync(request.Text, cancellationToken);
            return result.IsSuccess
                ? Results.Ok(result.Value)
                : ApiProblemResults.Problem(StatusCodes.Status400BadRequest, result.Error!);
        }).Produces<AiStyleResponseDto>().ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status429TooManyRequests)
        .RequireRateLimiting(RateLimitingSetup.AiPolicy);

        group.MapPost("/ai-style/stream", async (
            AiStyleRequestDto request,
            AdminService service,
            HttpContext httpContext,
            ILoggerFactory loggerFactory,
            CancellationToken cancellationToken) =>
        {
            var result = await service.OpenStyleStreamAsync(request.Text, cancellationToken);
            if (!result.IsSuccess)
            {
                return ApiProblemResults.Problem(StatusCodes.Status400BadRequest, result.Error!);
            }

            await AiStyleEventStream.WriteAsync(
                httpContext.Response,
                result.Value!,
                loggerFactory.CreateLogger(typeof(AiStyleEventStream)),
                cancellationToken);
            return Results.Empty;
        })
        .WithSummary("Streams the AI's styled version of one text as server-sent events (E-17, #147).")
        .WithDescription(
            "Events: delta {text} for each piece, then done {} or error {code, params}. The provider's settings are "
            + "checked before anything is sent: 400 ai_text_required, ai_provider_not_configured, ai_disabled or "
            + "ai_provider_request_failed. A provider that stops mid-answer ends the stream with error "
            + "ai_provider_stream_interrupted; an answer without text with error ai_provider_empty_response.")
        .Produces(StatusCodes.Status200OK, contentType: AiStyleEventStream.ContentType)
        .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status429TooManyRequests)
        .RequireRateLimiting(RateLimitingSetup.AiPolicy);

        group.MapPost("/ai-check", async (AdminService service, CancellationToken cancellationToken) =>
        {
            var result = await service.CheckAiConnectionAsync(cancellationToken);
            return result.IsSuccess
                ? Results.Ok(result.Value)
                : ApiProblemResults.Problem(StatusCodes.Status400BadRequest, result.Error!);
        }).Produces<AiConnectionCheckResultDto>().ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status429TooManyRequests)
        .RequireRateLimiting(RateLimitingSetup.AiPolicy);

        group.MapGet("/content/export", async (ClaimsPrincipal user, ContentTransferService service, CancellationToken cancellationToken) =>
                Results.Ok(await service.ExportAsync(user.GetUserId(), cancellationToken)))
            .WithSummary("The whole content of the site as one JSON file (A-09, #150).")
            .WithDescription(
                "Every article outside the trash, in every language and status, parents first: paragraphs, opinions with "
                + "school slugs, citations, tags, slugs, translation groups; the scholar opinions and the cited sources. "
                + "Uploaded images are exported as their URLs, not as files. Audit-logged (ContentExported).")
            .Produces<ContentExportDto>();

        group.MapGet("/content/articles/{id:int}/markdown", async (
                int id,
                ClaimsPrincipal user,
                ContentTransferService service,
                CancellationToken cancellationToken) =>
            {
                var (fileName, markdown) = await service.ExportMarkdownAsync(id, user.GetUserId(), cancellationToken);
                return Results.File(System.Text.Encoding.UTF8.GetBytes(markdown), "text/markdown; charset=utf-8", fileName);
            })
            .WithSummary("One article as Markdown with YAML front matter (A-09, #150). Audit-logged (ContentExported).")
            .Produces<string>(StatusCodes.Status200OK, "text/markdown")
            .ProducesApiProblem(StatusCodes.Status404NotFound);

        group.MapPost("/content/import", async (
                ContentImportRequestDto request,
                ClaimsPrincipal user,
                ContentTransferService service,
                CancellationToken cancellationToken) =>
                Results.Ok(await service.ImportAsync(request, user.GetUserId(), cancellationToken)))
            .WithSummary("Checks (dryRun, the default) or imports a content file made by /admin/content/export (A-09, #150).")
            .WithDescription(
                "Nothing on the site is overwritten or deleted: an article whose slug the site has in its language is skipped "
                + "(mode Skip, the default; its children and translations attach to the site's article) or created as a copy "
                + "under a new slug (mode Copy). Every imported article is a Draft with a revision. Articles are created through "
                + "the regular save, so an invalid one is reported in failures and the rest go on. At most 20 MB, 2000 articles, "
                + "5000 sources and 500 scholar opinions. Answers 400 content_import_format_invalid, content_import_too_large "
                + "or content_import_reference_invalid. A real import is one audit entry (ContentImported).")
            .WithMetadata(new RequestSizeLimitAttribute(ContentTransferService.MaxImportBytes))
            .Produces<ContentImportResultDto>()
            .ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status413PayloadTooLarge);

        return builder;
    }
}
