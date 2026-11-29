using Mktba.Application.Services;

namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// Deletes autosaved drafts nobody has written for <see cref="ArticleDraftService.Lifetime"/>
/// (E-02, #75): once at start and then every <see cref="DefaultInterval"/>. Such a draft is already
/// treated as gone before that, so the timing only bounds how long the row stays in the database.
/// </summary>
public sealed class ArticleDraftCleanupJob(ILogger<ArticleDraftCleanupJob> logger) : IPeriodicJob
{
    public const string HeartbeatName = "article-draft-cleanup";
    public static readonly TimeSpan DefaultInterval = TimeSpan.FromHours(6);

    public string Name => HeartbeatName;

    public TimeSpan Interval => DefaultInterval;

    public async Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken)
    {
        var removed = await services.GetRequiredService<ArticleDraftService>().DeleteExpiredAsync(cancellationToken);
        if (removed > 0)
        {
            logger.LogInformation("Deleted {Count} abandoned article draft(s).", removed);
        }

        return PeriodicJobRun.Succeeded;
    }
}
