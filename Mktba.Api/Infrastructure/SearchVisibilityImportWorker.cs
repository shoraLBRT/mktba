using Microsoft.Extensions.Options;
using Mktba.Api.Observability;
using Mktba.Application.Configuration;
using Mktba.Application.Services.SearchVisibility;

namespace Mktba.Api.Infrastructure;

/// <summary>
/// Runs <see cref="SearchVisibilityImportService"/> (N-10, #152) once at start and then every
/// <see cref="SearchVisibilityOptions.ImportIntervalHours"/>: imports the days of Yandex Webmaster
/// and Google Search Console not stored yet. Off with <c>SearchVisibility:Enabled</c> false or when
/// no engine is connected. One API instance is assumed, as for the analytics aggregation.
/// </summary>
public sealed class SearchVisibilityImportWorker : BackgroundService
{
    public const string HeartbeatName = "search-visibility-import";

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly IEnumerable<ISearchVisibilityProvider> _providers;
    private readonly TimeProvider _timeProvider;
    private readonly SearchVisibilityOptions _options;
    private readonly WorkerHeartbeats _heartbeats;
    private readonly ILogger<SearchVisibilityImportWorker> _logger;

    public SearchVisibilityImportWorker(
        IServiceScopeFactory scopeFactory,
        IEnumerable<ISearchVisibilityProvider> providers,
        TimeProvider timeProvider,
        IOptions<SearchVisibilityOptions> options,
        WorkerHeartbeats heartbeats,
        ILogger<SearchVisibilityImportWorker> logger)
    {
        _scopeFactory = scopeFactory;
        _providers = providers;
        _timeProvider = timeProvider;
        _options = options.Value;
        _heartbeats = heartbeats;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!_options.Enabled || !_providers.Any(p => p.IsConfigured))
        {
            _logger.LogInformation("Search visibility import is off: no search engine is connected (SearchVisibility:Yandex, SearchVisibility:Google).");
            return;
        }

        _heartbeats.Started(HeartbeatName, _options.ImportInterval);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _scopeFactory.CreateScope();
                var run = await scope.ServiceProvider.GetRequiredService<SearchVisibilityImportService>().RunAsync(stoppingToken);
                _logger.LogInformation(
                    "Search visibility: {Days} engine-day(s) imported, {Removed} removed past the retention.", run.DaysImported, run.DaysRemoved);
                if (run.FailedEngines.Count > 0)
                {
                    _heartbeats.Failed(HeartbeatName);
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
                _logger.LogError(exception, "Search visibility import failed.");
            }

            try
            {
                await Task.Delay(_options.ImportInterval, _timeProvider, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }
}
