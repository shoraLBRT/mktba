namespace Mktba.Domain.Entities;

/// <summary>
/// An internal link in an article's text (O-11, #155): the article's Markdown links to
/// <c>/{TargetSlug}</c>. Kept by slug, not by article, so a link to an old slug (it redirects) or to
/// an article created later still counts; the target is resolved when read, through the current
/// slugs and <see cref="ArticleSlugRedirect"/> of the default locale (a <c>/{slug}</c> link opens the
/// Russian page). Rewritten with every save of the article's text.
/// </summary>
public class ArticleLink
{
    public int ArticleId { get; set; }
    public Article Article { get; set; } = null!;
    /// <summary>The linked slug, lower case.</summary>
    public string TargetSlug { get; set; } = string.Empty;
}
