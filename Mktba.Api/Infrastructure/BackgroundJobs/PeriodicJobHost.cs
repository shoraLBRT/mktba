using Mktba.Api.Observability;

namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// Runs one <see cref="IPeriodicJob"/> for the life of the process (X-08, #162): once at start, then
/// after every pause (<see cref="PeriodicJobSchedule.PauseAfter"/>), through <see cref="TimeProvider"/>.
/// An exception is logged and counted as a failed run: the database being away must not end the job
/// for the life of the process.
/// </summary>
public sealed class PeriodicJobHost<TJob> : BackgroundService
    where TJob : IPeriodicJob
{
    private readonly TJob _job;
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly TimeProvider _timeProvider;
    private readonly WorkerHeartbeats _heartbeats;
    private readonly ILogger _logger;

    public PeriodicJobHost(
        TJob job,
        IServiceScopeFactory scopeFactory,
        TimeProvider timeProvider,
        WorkerHeartbeats heartbeats,
        ILoggerFactory loggerFactory)
    {
        _job = job;
        _scopeFactory = scopeFactory;
        _timeProvider = timeProvider;
        _heartbeats = heartbeats;
        _logger = loggerFactory.CreateLogger(typeof(TJob));
    }

    /// <summary>The job this host runs.</summary>
    public IPeriodicJob Job => _job;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (_job.DisabledReason is { } reason)
        {
            _logger.LogInformation("Background job {Job} is off: {Reason}", _job.Name, reason);
            return;
        }

        var failedRuns = 0;
        _heartbeats.Started(_job.Name, _job.Interval);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _scopeFactory.CreateScope();
                var run = await _job.RunAsync(scope.ServiceProvider, stoppingToken);
                if (run.Failed)
                {
                    failedRuns++;
                    _heartbeats.Failed(_job.Name);
                }
                else
                {
                    failedRuns = 0;
                    _heartbeats.Succeeded(_job.Name);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                failedRuns++;
                _heartbeats.Failed(_job.Name);
                _logger.LogError(exception, "Background job {Job} failed.", _job.Name);
            }

            try
            {
                await Task.Delay(PeriodicJobSchedule.PauseAfter(_job, failedRuns), _timeProvider, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }
}

/// <summary>How long a <see cref="PeriodicJobHost{TJob}"/> waits between runs (X-08, #162).</summary>
public static class PeriodicJobSchedule
{
    /// <summary>
    /// The interval after a good run; after <paramref name="failedRuns"/> failed runs in a row the
    /// job's <see cref="IPeriodicJob.RetryDelay"/>, but never less than the interval.
    /// </summary>
    public static TimeSpan PauseAfter(IPeriodicJob job, int failedRuns)
    {
        if (failedRuns <= 0)
        {
            return job.Interval;
        }

        var retry = job.RetryDelay(failedRuns);
        return retry > job.Interval ? retry : job.Interval;
    }
}

public static class PeriodicJobServiceCollectionExtensions
{
    /// <summary>Registers <typeparamref name="TJob"/> as a singleton and a hosted service that runs it.</summary>
    public static IServiceCollection AddPeriodicJob<TJob>(this IServiceCollection services)
        where TJob : class, IPeriodicJob
    {
        services.AddSingleton<TJob>();
        services.AddHostedService<PeriodicJobHost<TJob>>();
        return services;
    }
}
