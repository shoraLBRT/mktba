namespace Mktba.Api.Infrastructure;

/// <summary>
/// Endpoints whose answers search engines must not index (C-06, #132): readers' comments are not the
/// site's text, and the public comment list is a plain GET a crawler can reach on the API host.
/// </summary>
internal static class NoIndexExtensions
{
    public const string RobotsTag = "noindex, nofollow";

    /// <summary>
    /// Answers this endpoint with <c>X-Robots-Tag: noindex, nofollow</c>. The header is added when the
    /// response starts, so an error the exception handler writes (after clearing the headers) gets it too.
    /// </summary>
    public static TBuilder NoIndex<TBuilder>(this TBuilder builder)
        where TBuilder : IEndpointConventionBuilder
        => builder.AddEndpointFilter(async (invocation, next) =>
        {
            var response = invocation.HttpContext.Response;
            response.OnStarting(() =>
            {
                response.Headers["X-Robots-Tag"] = RobotsTag;
                return Task.CompletedTask;
            });
            return await next(invocation);
        });
}
