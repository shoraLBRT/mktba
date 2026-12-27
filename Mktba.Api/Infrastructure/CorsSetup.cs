namespace Mktba.Api.Infrastructure;

/// <summary>
/// The <c>Cors</c> configuration section (X-01, #63): the site origins allowed to call the API from a
/// browser with credentials (the refresh cookie), for example <c>https://mktba.ru</c>. Loopback and
/// <c>localhost</c> origins are allowed only outside Production (local development: Vite on <c>:5173</c>):
/// in production another program or page on a visitor's own computer must not read their session.
/// </summary>
public sealed class CorsSettings
{
    public const string SectionName = "Cors";

    /// <summary>Exact origins: scheme, host and, when not the default, port; no path.</summary>
    public string[] AllowedOrigins { get; set; } = [];
}

internal static class CorsSetup
{
    public const string PolicyName = "AllowMktbaReact";

    /// <exception cref="InvalidOperationException">An entry of <c>Cors:AllowedOrigins</c> is not an http(s) origin.</exception>
    public static IServiceCollection AddMktbaCors(this IServiceCollection services, IConfiguration configuration, IHostEnvironment environment)
    {
        var settings = configuration.GetSection(CorsSettings.SectionName).Get<CorsSettings>() ?? new CorsSettings();
        var allowed = ParseOrigins(settings.AllowedOrigins);
        var allowLoopback = !environment.IsProduction();

        services.AddCors(options => options.AddPolicy(PolicyName, policy => policy
            .SetIsOriginAllowed(origin => IsAllowed(origin, allowed, allowLoopback))
            .AllowAnyMethod()
            .AllowAnyHeader()
            // The content save answers the article's new version as its ETag (E-16, #146).
            .WithExposedHeaders("ETag")
            .AllowCredentials()));
        return services;
    }

    /// <summary>Loopback / <c>localhost</c> with <paramref name="allowLoopback"/>, or exactly one of <paramref name="allowed"/>.</summary>
    internal static bool IsAllowed(string origin, IReadOnlySet<string> allowed, bool allowLoopback)
    {
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri))
        {
            return false;
        }

        return (allowLoopback && (uri.IsLoopback || string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)))
            || allowed.Contains(uri.GetLeftPart(UriPartial.Authority));
    }

    internal static IReadOnlySet<string> ParseOrigins(IEnumerable<string> origins)
    {
        var result = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in origins)
        {
            var value = raw.Trim().TrimEnd('/');
            if (value.Length == 0)
            {
                continue;
            }

            if (!Uri.TryCreate(value, UriKind.Absolute, out var uri)
                || (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp)
                || uri.PathAndQuery != "/"
                || !string.IsNullOrEmpty(uri.Fragment))
            {
                throw new InvalidOperationException($"Cors:AllowedOrigins: '{raw}' is not an origin such as https://mktba.ru.");
            }

            result.Add(uri.GetLeftPart(UriPartial.Authority));
        }

        return result;
    }
}
