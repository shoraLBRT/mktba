using System.Collections.Concurrent;

namespace Mktba.Application.Services
{
    /// <summary>
    /// Who has an article open in the editor (E-16, #146), kept in memory: each open editor reports
    /// itself every <see cref="HeartbeatInterval"/>, and a report older than <see cref="Ttl"/> counts as
    /// gone. Expiry is computed when read, through <see cref="TimeProvider"/>; there is no cleanup job
    /// (an article's stale reports are dropped on its next report, all of them once many articles
    /// are held). The API runs as one instance; a restart forgets everyone, who reappear with their
    /// next report. Only a warning is built on it: nothing is locked.
    /// </summary>
    public sealed class ArticleEditingPresence
    {
        /// <summary>How often an open editor reports itself (default chosen for #146, open for the owner).</summary>
        public static readonly TimeSpan HeartbeatInterval = TimeSpan.FromSeconds(30);

        /// <summary>How long a report counts: three missed reports and the editor is gone.</summary>
        public static readonly TimeSpan Ttl = TimeSpan.FromSeconds(90);

        /// <summary>Above this many articles a report also drops every article's stale reports.</summary>
        internal const int SweepThreshold = 1000;

        private readonly ConcurrentDictionary<int, ConcurrentDictionary<int, DateTimeOffset>> _articles = new();
        private readonly TimeProvider _clock;

        public ArticleEditingPresence(TimeProvider clock)
        {
            _clock = clock;
        }

        /// <summary>Records that <paramref name="userId"/> has the article open now.</summary>
        public void Report(int articleId, int userId)
        {
            var now = _clock.GetUtcNow();
            var editors = _articles.GetOrAdd(articleId, _ => new ConcurrentDictionary<int, DateTimeOffset>());
            editors[userId] = now;
            DropStale(editors, now);
            if (_articles.Count > SweepThreshold)
            {
                Sweep(now);
            }
        }

        /// <summary>Forgets <paramref name="userId"/>'s report: the editor was closed.</summary>
        public void Leave(int articleId, int userId)
        {
            if (_articles.TryGetValue(articleId, out var editors))
            {
                editors.TryRemove(userId, out _);
                if (editors.IsEmpty)
                {
                    _articles.TryRemove(new KeyValuePair<int, ConcurrentDictionary<int, DateTimeOffset>>(articleId, editors));
                }
            }
        }

        /// <summary>The users other than <paramref name="userId"/> with a live report, with its time, oldest first.</summary>
        public IReadOnlyList<(int UserId, DateTimeOffset LastSeenAt)> Others(int articleId, int userId)
        {
            if (!_articles.TryGetValue(articleId, out var editors))
            {
                return [];
            }

            var now = _clock.GetUtcNow();
            return editors
                .Where(e => e.Key != userId && IsLive(e.Value, now))
                .OrderBy(e => e.Value)
                .ThenBy(e => e.Key)
                .Select(e => (e.Key, e.Value))
                .ToList();
        }

        private static bool IsLive(DateTimeOffset reportedAt, DateTimeOffset now) => now - reportedAt < Ttl;

        private static void DropStale(ConcurrentDictionary<int, DateTimeOffset> editors, DateTimeOffset now)
        {
            foreach (var (userId, reportedAt) in editors)
            {
                if (!IsLive(reportedAt, now))
                {
                    editors.TryRemove(new KeyValuePair<int, DateTimeOffset>(userId, reportedAt));
                }
            }
        }

        private void Sweep(DateTimeOffset now)
        {
            foreach (var (articleId, editors) in _articles)
            {
                DropStale(editors, now);
                if (editors.IsEmpty)
                {
                    _articles.TryRemove(new KeyValuePair<int, ConcurrentDictionary<int, DateTimeOffset>>(articleId, editors));
                }
            }
        }

        /// <summary>Articles held, stale ones included; for tests.</summary>
        internal int ArticleCount => _articles.Count;
    }
}
