namespace Mktba.Domain.Entities;

/// <summary>
/// The site's settings an admin changes at runtime (A-08, #149): one row. Every value is optional —
/// null keeps the default the deployment gives (the dictionaries' name and description,
/// <c>VITE_METRIKA_ID</c>, <c>YANDEX_VERIFICATION</c> / <c>GOOGLE_SITE_VERIFICATION</c>, the generated
/// robots.txt). Only validated plain values are kept — a counter number, verification tokens, robots
/// paths — never script or HTML: the site's own templates render them.
/// </summary>
public class SiteSettings
{
    public int Id { get; set; }

    /// <summary>The site's name in every language (header, titles, og:site_name).</summary>
    public string? SiteName { get; set; }

    /// <summary>The site's description on Russian pages (meta description, Open Graph).</summary>
    public string? DescriptionRu { get; set; }

    /// <summary>The site's description on English pages.</summary>
    public string? DescriptionEn { get; set; }

    /// <summary>The Yandex Metrika counter number.</summary>
    public long? MetrikaCounterId { get; set; }

    /// <summary>The token of the <c>yandex-verification</c> meta tag.</summary>
    public string? YandexVerification { get; set; }

    /// <summary>The token of the <c>google-site-verification</c> meta tag.</summary>
    public string? GoogleVerification { get; set; }

    /// <summary>True closes the whole site from indexing: robots.txt answers <c>Disallow: /</c>.</summary>
    public bool CloseFromIndexing { get; set; }

    /// <summary>Extra robots.txt <c>Disallow</c> paths, one per line, after the generated rules.</summary>
    public string? RobotsDisallow { get; set; }
}
