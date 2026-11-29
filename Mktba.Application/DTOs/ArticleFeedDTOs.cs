namespace Mktba.Application.DTOs
{
    /// <summary>One entry of a language's Atom feed of new and updated articles (O-14, #156).</summary>
    /// <param name="Id">Article id.</param>
    /// <param name="Title">Article title.</param>
    /// <param name="Slug">URL segment of the article: the reader's link is <c>/{slug}</c> (<c>/en/{slug}</c> in English).</param>
    /// <param name="Summary">The article's description: SEO description, else summary, else an excerpt of the first paragraph; null when none.</param>
    /// <param name="PublishedAt">When the article first became Published (UTC).</param>
    /// <param name="UpdatedAt">Its latest change (UTC): when it was last saved, or <paramref name="PublishedAt"/> when that is later.</param>
    /// <param name="Authors">Display names of the people credited, the author first, as the article page shows them; a user without a public name is left out.</param>
    public record ArticleFeedEntryDto(int Id, string Title, string Slug, string? Summary, DateTime PublishedAt, DateTime UpdatedAt, List<string> Authors);
}
