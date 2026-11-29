using System.Text.RegularExpressions;
using Mktba.Infrastructure.Data;

namespace Mktba.Application.Services;

/// <summary>
/// The article slugs a Markdown text links to (O-11, #155): the server's copy of the editor's rule
/// (<c>internalArticleSlug</c> / <c>findInternalLinkSlugs</c> in <c>pages/add-article/internalLinks.ts</c>,
/// E-10). An article link is site-relative with one path segment, <c>[text](/{slug})</c> or a
/// reference definition <c>[ref]: /{slug}</c>, query and fragment ignored, not a reserved route and
/// without a dot. Images and code are not links. Regular expressions, not a Markdown parser: an
/// unusual construct may be missed, which only loses one «упоминается в» entry.
/// </summary>
public static partial class ArticleLinkExtractor
{
    /// <summary>The distinct slugs, lower case, in order of first appearance.</summary>
    public static List<string> Slugs(IEnumerable<string?> markdownTexts)
    {
        var slugs = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var markdown in markdownTexts)
        {
            if (string.IsNullOrEmpty(markdown) || (!markdown.Contains("](") && !markdown.Contains("]:")))
            {
                continue;
            }

            var text = InlineCode().Replace(FencedCode().Replace(markdown, string.Empty), string.Empty);
            var hrefs = InlineLink().Matches(text)
                .Where(match => match.Groups["image"].Length == 0)
                .Select(match => match.Groups["href"].Value)
                .Concat(ReferenceDefinition().Matches(text).Select(match => match.Groups["href"].Value));
            foreach (var href in hrefs)
            {
                if (SlugOf(href) is { } slug && seen.Add(slug))
                {
                    slugs.Add(slug);
                }
            }
        }

        return slugs;
    }

    /// <summary>The article slug <paramref name="href"/> points at, or null when it is not an article link.</summary>
    public static string? SlugOf(string href)
    {
        href = href.Trim();
        if (href.StartsWith('<') && href.EndsWith('>'))
        {
            href = href[1..^1];
        }

        if (!href.StartsWith('/') || href.StartsWith("//", StringComparison.Ordinal))
        {
            return null;
        }

        var path = href.Split('?', '#')[0];
        var segments = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (segments.Length != 1)
        {
            return null;
        }

        string slug;
        try
        {
            slug = Uri.UnescapeDataString(segments[0]).ToLowerInvariant();
        }
        catch (UriFormatException)
        {
            return null;
        }

        return slug.Contains('.') || slug.Length > MktbaDbContext.ArticleSlugMaxLength || ArticleSlugRules.IsReserved(slug)
            ? null
            : slug;
    }

    [GeneratedRegex(@"^ {0,3}(```|~~~)[^\n]*\n.*?(^ {0,3}\1[^\n]*$|\z)", RegexOptions.Multiline | RegexOptions.Singleline)]
    private static partial Regex FencedCode();

    [GeneratedRegex(@"(`+)(?!`).+?(?<!`)\1(?!`)", RegexOptions.Singleline)]
    private static partial Regex InlineCode();

    [GeneratedRegex(@"(?<image>!?)\[(?:[^\[\]\n]|\[[^\[\]\n]*\])*\]\(\s*(?<href><[^>\n]*>|[^\s)]+)")]
    private static partial Regex InlineLink();

    [GeneratedRegex(@"^ {0,3}\[[^\]\n]+\]:[ \t]*(?<href><[^>\n]*>|\S+)", RegexOptions.Multiline)]
    private static partial Regex ReferenceDefinition();
}
