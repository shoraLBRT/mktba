using Mktba.Application.DTOs;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services
{
    /// <summary>
    /// A language's Atom feed of new and updated articles (O-14, #156): the lists of
    /// <see cref="RecentArticlesService"/> merged, with each article's description and credits.
    /// </summary>
    public class ArticleFeedService
    {
        /// <summary>Entries of one feed.</summary>
        public const int Limit = RecentArticlesService.MaxLimit;

        private readonly RecentArticlesService _recent;
        private readonly ArticleRepository _articleRepository;

        public ArticleFeedService(RecentArticlesService recent, ArticleRepository articleRepository)
        {
            _recent = recent;
            _articleRepository = articleRepository;
        }

        /// <summary>
        /// The <see cref="Limit"/> articles of the language most recently published or updated, by the
        /// rule of <see cref="RecentArticlesService"/>; latest change first. The same feed for every caller.
        /// </summary>
        /// <param name="requestedLocale">Language of the feed; null or blank means <see cref="Locales.Default"/>.</param>
        /// <exception cref="Exceptions.ValidationException">locale_unsupported.</exception>
        public async Task<List<ArticleFeedEntryDto>> GetAsync(string? requestedLocale, CancellationToken cancellationToken = default)
        {
            var recent = await _recent.GetAsync(requestedLocale, Limit, cancellationToken);
            var listed = recent.New.Concat(recent.Updated)
                .DistinctBy(article => article.Id)
                .OrderByDescending(article => Latest(article.UpdatedAt, article.PublishedAt))
                .ThenByDescending(article => article.Id)
                .Take(Limit)
                .ToList();
            if (listed.Count == 0) return [];

            var articles = (await _articleRepository.GetFeedArticlesAsync(listed.Select(article => article.Id).ToList(), cancellationToken))
                .ToDictionary(article => article.Id);

            return listed
                .Where(entry => articles.ContainsKey(entry.Id))
                .Select(entry => new ArticleFeedEntryDto(
                    entry.Id, entry.Title, entry.Slug, ArticleSeo.Description(articles[entry.Id]), entry.PublishedAt,
                    Latest(entry.UpdatedAt, entry.PublishedAt), Credits(articles[entry.Id])))
                .ToList();
        }

        private static DateTime Latest(DateTime a, DateTime b) => a > b ? a : b;

        /// <summary>The rule of the article page's credits: the author first, then the co-authors by user id; named users only.</summary>
        private static List<string> Credits(Article article)
            => new[] { article.Author }
                .Concat(article.CoAuthors.OrderBy(coAuthor => coAuthor.UserId).Select(coAuthor => coAuthor.User))
                .Where(user => user is { DisplayName: not null, Slug: not null })
                .Select(user => user!.DisplayName!)
                .Distinct()
                .ToList();
    }
}
