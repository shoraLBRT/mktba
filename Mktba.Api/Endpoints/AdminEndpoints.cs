using System.Security.Claims;
using Mktba.Api.Infrastructure;
using Mktba.Application.DTOs;
using Mktba.Application.Services;

namespace Mktba.Api.Endpoints;

public static class AdminEndpoints
{
    public static IEndpointRouteBuilder MapAdminEndpoints(this IEndpointRouteBuilder builder)
    {
        var group = builder.MapGroup("/admin").WithTags("Admin").RequireAuthorization(Policies.CanConfigure);

        group.MapPost("/cleanup", async (AdminService service, CancellationToken cancellationToken) =>
        {
            var result = await service.CleanupDemoDataAsync(cancellationToken);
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

        group.MapPost("/ai-check", async (AdminService service, CancellationToken cancellationToken) =>
        {
            var result = await service.CheckAiConnectionAsync(cancellationToken);
            return result.IsSuccess
                ? Results.Ok(result.Value)
                : ApiProblemResults.Problem(StatusCodes.Status400BadRequest, result.Error!);
        }).Produces<AiConnectionCheckResultDto>().ProducesApiProblem(StatusCodes.Status400BadRequest, StatusCodes.Status429TooManyRequests)
        .RequireRateLimiting(RateLimitingSetup.AiPolicy);

        return builder;
    }
}
