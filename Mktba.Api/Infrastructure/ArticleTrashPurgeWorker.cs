using Microsoft.Extensions.Options;
using Mktba.Api.Observability;
using Mktba.Application.Configuration;
using Mktba.Application.Services;

namespace Mktba.Api.Infrastructure;

/// <summary>
/// Deletes for good the articles that have been in the trash longer than
/// <see cref="TrashOptions.RetentionDays"/> (M-11 follow-up, #355; owner decision in #198: 7 days),
/// through <see cref="ArticleService.PurgeExpiredAsync"/>: once at start and then every
/// <see cref="TrashOptions.PurgeIntervalHours"/>. Each purge is audit-logged without an actor.
/// </summary>
public sealed class ArticleTrashPurgeWorker : BackgroundService
{
    public const string HeartbeatName = "article-trash-purge";

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly TimeProvider _timeProvider;
    private readonly TrashOptions _options;
    private readonly WorkerHeartbeats _heartbeats;
    private readonly ILogger<ArticleTrashPurgeWorker> _logger;

    public ArticleTrashPurgeWorker(
        IServiceScopeFactory scopeFactory,
        TimeProvider timeProvider,
        IOptions<TrashOptions> options,
        WorkerHeartbeats heartbeats,
        ILogger<ArticleTrashPurgeWorker> logger)
    {
        _heartbeats = heartbeats;
        _scopeFactory = scopeFactory;
        _timeProvider = timeProvider;
        _options = options.Value;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _heartbeats.Started(HeartbeatName, _options.PurgeInterval);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _scopeFactory.CreateScope();
                var run = await scope.ServiceProvider.GetRequiredService<ArticleService>()
                    .PurgeExpiredAsync(_options.Retention, stoppingToken);
                if (run.Purged > 0)
                {
                    _logger.LogInformation(
                        "Purged {Count} article(s) kept in the trash longer than {Days} days.", run.Purged, _options.Retention.TotalDays);
                }

                if (run.Failed > 0)
                {
                    _heartbeats.Failed(HeartbeatName);
                    _logger.LogError(run.FirstError, "Trash purge failed for {Count} article(s).", run.Failed);
                }
                else
                {
                    _heartbeats.Succeeded(HeartbeatName);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                // The database being away must not end the worker for the life of the process.
                _heartbeats.Failed(HeartbeatName);
                _logger.LogError(exception, "Trash purge failed.");
            }

            try
            {
                await Task.Delay(_options.PurgeInterval, _timeProvider, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }
}
