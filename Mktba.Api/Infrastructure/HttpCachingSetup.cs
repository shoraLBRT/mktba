using System.Security.Cryptography;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Primitives;
using Microsoft.Net.Http.Headers;

namespace Mktba.Api.Infrastructure;

/// <summary>
/// HTTP caching of API responses (O-15, #157; defaults chosen by the agent, open for the owner in #157).
/// Nothing is cached unless it is safe to share: every response gets <c>Cache-Control: no-store</c>
/// unless an endpoint set its own (<c>GET /files/{name}</c> is immutable for a year). The exception is an
/// anonymous GET (no <c>Authorization</c> header) of a public endpoint (no authorization policy) that
/// answers 200: it gets a weak <c>ETag</c> — a hash of the body — and <c>Cache-Control: public, no-cache</c>
/// with <c>Vary: Authorization</c>, so a browser keeps it but asks again every time, and a matching
/// <c>If-None-Match</c> is answered 304 without the body.
/// <para>
/// Revalidating on every request is the invalidation "on publish": the hash changes as soon as a
/// publish, an edit, a move or a trash changes what the endpoint answers, so no cache serves content
/// older than the last change, and there is no server-side copy to reset. The ETag is weak, so the
/// compression of the reverse proxy (<c>deploy/Caddyfile</c>) does not touch it.
/// </para>
/// </summary>
internal static class HttpCachingSetup
{
    public const string NoStore = "no-store";
    public const string Revalidate = "public, no-cache";

    /// <summary>Public, but never revalidated by body hash: sessions and cookies, files (their own header, large bodies), probes.</summary>
    private static readonly string[] ExcludedPrefixes = ["/auth", "/files", "/health", "/swagger"];

    public static IApplicationBuilder UseMktbaHttpCaching(this IApplicationBuilder app) =>
        app.Use(async (context, next) =>
        {
            context.Response.OnStarting(() =>
            {
                context.Response.Headers.TryAdd(HeaderNames.CacheControl, NoStore);
                return Task.CompletedTask;
            });

            if (!IsShareable(context))
            {
                await next(context);
                return;
            }

            var original = context.Response.Body;
            await using var buffer = new MemoryStream();
            context.Response.Body = buffer;
            try
            {
                await next(context);
            }
            finally
            {
                context.Response.Body = original;
            }

            var response = context.Response;
            if (response.StatusCode == StatusCodes.Status200OK && !response.Headers.ContainsKey(HeaderNames.CacheControl)
                && !response.Headers.ContainsKey(HeaderNames.ETag))
            {
                var etag = WeakTag(buffer);
                response.Headers.ETag = etag.ToString();
                response.Headers.CacheControl = Revalidate;
                response.Headers.Append(HeaderNames.Vary, HeaderNames.Authorization);
                if (Matches(context.Request.Headers.IfNoneMatch, etag))
                {
                    response.StatusCode = StatusCodes.Status304NotModified;
                    response.ContentLength = null;
                    response.Headers.ContentType = StringValues.Empty;
                    return;
                }
            }

            response.ContentLength = buffer.Length;
            buffer.Position = 0;
            await buffer.CopyToAsync(original, context.RequestAborted);
        });

    /// <summary>An anonymous GET of an endpoint that requires no policy, outside <see cref="ExcludedPrefixes"/>.</summary>
    internal static bool IsShareable(HttpContext context)
    {
        if (!HttpMethods.IsGet(context.Request.Method) || context.Request.Headers.ContainsKey(HeaderNames.Authorization))
        {
            return false;
        }

        if (ExcludedPrefixes.Any(prefix => context.Request.Path.StartsWithSegments(prefix)))
        {
            return false;
        }

        var endpoint = context.GetEndpoint();
        return endpoint is not null && IsPublic(endpoint);
    }

    /// <summary>The same reading of the metadata as the authorization matrix test: no policy, or explicitly anonymous.</summary>
    internal static bool IsPublic(Endpoint endpoint) =>
        endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null || endpoint.Metadata.GetMetadata<IAuthorizeData>() is null;

    private static EntityTagHeaderValue WeakTag(MemoryStream body)
    {
        var hash = SHA256.HashData(body.GetBuffer().AsSpan(0, (int)body.Length));
        var tag = Convert.ToBase64String(hash, 0, 16).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        return new EntityTagHeaderValue($"\"{tag}\"", isWeak: true);
    }

    private static bool Matches(StringValues ifNoneMatch, EntityTagHeaderValue etag) =>
        ifNoneMatch.Count > 0
        && EntityTagHeaderValue.TryParseList(ifNoneMatch, out var tags)
        && tags.Any(tag => tag.Equals(EntityTagHeaderValue.Any) || tag.Compare(etag, useStrongComparison: false));
}
