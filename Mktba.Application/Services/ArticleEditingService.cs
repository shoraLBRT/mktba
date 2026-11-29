using Mktba.Application.DTOs;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services
{
    /// <summary>
    /// The editor's «someone else is editing» warning (E-16, #146) over <see cref="ArticleEditingPresence"/>.
    /// Whether the caller may edit the article is checked by the API's article access filter.
    /// </summary>
    public class ArticleEditingService
    {
        private readonly ArticleEditingPresence _presence;
        private readonly UserRepository _users;

        public ArticleEditingService(ArticleEditingPresence presence, UserRepository users)
        {
            _presence = presence;
            _users = users;
        }

        /// <summary>Records that the user has the article open and returns who else has it open.</summary>
        public async Task<ArticleEditingDto> ReportAsync(int articleId, int userId, CancellationToken cancellationToken = default)
        {
            _presence.Report(articleId, userId);
            var others = _presence.Others(articleId, userId);
            var names = others.Count == 0
                ? new Dictionary<int, string?>()
                : await _users.GetDisplayNamesAsync(others.Select(o => o.UserId).ToList(), cancellationToken);
            var editors = others
                .Where(o => names.ContainsKey(o.UserId))
                .Select(o => new ArticleEditorPresenceDto(o.UserId, names[o.UserId], o.LastSeenAt.UtcDateTime))
                .ToList();
            return new ArticleEditingDto(editors, (int)ArticleEditingPresence.HeartbeatInterval.TotalSeconds);
        }

        /// <summary>Forgets the user's report: they closed the editor.</summary>
        public void Leave(int articleId, int userId) => _presence.Leave(articleId, userId);
    }
}
