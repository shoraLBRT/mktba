namespace Mktba.Application.DTOs
{
    /// <summary>
    /// The site's settings (A-08, #149). Null (or false, an empty list) keeps the deployment's default:
    /// the dictionaries' name and description, <c>VITE_METRIKA_ID</c>, the <c>YANDEX_VERIFICATION</c> /
    /// <c>GOOGLE_SITE_VERIFICATION</c> tokens, the generated robots.txt. Every value is public — it ends up
    /// in every page or in robots.txt — so the same shape is read by the SSR server anonymously.
    /// </summary>
    /// <param name="SiteName">The site's name in every language; at most 60 characters.</param>
    /// <param name="DescriptionRu">The site's description on Russian pages; at most 160 characters.</param>
    /// <param name="DescriptionEn">The site's description on English pages; at most 160 characters.</param>
    /// <param name="MetrikaCounterId">The Yandex Metrika counter number (1 to 11 digits).</param>
    /// <param name="YandexVerification">The yandex-verification token: 1–128 Latin letters, digits, '-' and '_'.</param>
    /// <param name="GoogleVerification">The google-site-verification token, by the same rule.</param>
    /// <param name="CloseFromIndexing">True: robots.txt answers <c>Disallow: /</c> for the whole site.</param>
    /// <param name="RobotsDisallow">Extra robots.txt Disallow paths after the generated rules: at most 20, each starting with '/', at most 200 characters of Latin letters, digits and <c>/_-.~*$%?=&amp;</c>.</param>
    public record SiteSettingsDto(
        string? SiteName,
        string? DescriptionRu,
        string? DescriptionEn,
        long? MetrikaCounterId,
        string? YandexVerification,
        string? GoogleVerification,
        bool CloseFromIndexing,
        List<string> RobotsDisallow);
}
