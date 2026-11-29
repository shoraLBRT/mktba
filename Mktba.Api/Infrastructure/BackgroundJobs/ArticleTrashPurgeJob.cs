using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services;

namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// Deletes for good the articles that have been in the trash longer than
/// <see cref="TrashOptions.RetentionDays"/> (M-11 follow-up, #355; owner decision in #198: 7 days),
/// through <see cref="ArticleService.PurgeExpiredAsync"/>: once at start and then every
/// <see cref="TrashOptions.PurgeIntervalHours"/>. Each purge is audit-logged without an actor.
/// </summary>
public sealed class ArticleTrashPurgeJob(IOptions<TrashOptions> options, ILogger<ArticleTrashPurgeJob> logger) : IPeriodicJob
{
    public const string HeartbeatName = "article-trash-purge";

    private readonly TrashOptions _options = options.Value;

    public string Name => HeartbeatName;

    public TimeSpan Interval => _options.PurgeInterval;

    public async Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken)
    {
        var run = await services.GetRequiredService<ArticleService>().PurgeExpiredAsync(_options.Retention, cancellationToken);
        if (run.Purged > 0)
        {
            logger.LogInformation(
                "Purged {Count} article(s) kept in the trash longer than {Days} days.", run.Purged, _options.Retention.TotalDays);
        }

        if (run.Failed > 0)
        {
            logger.LogError(run.FirstError, "Trash purge failed for {Count} article(s).", run.Failed);
            return PeriodicJobRun.Failure;
        }

        return PeriodicJobRun.Succeeded;
    }
}
