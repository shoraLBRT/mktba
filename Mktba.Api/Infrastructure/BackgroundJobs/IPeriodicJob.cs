namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// One recurring background job (X-08, #162): sending the email outboxes, delivering feedback,
/// building the analytics summaries, the cleanups. <see cref="PeriodicJobHost{TJob}"/> runs it once at
/// start and then every <see cref="Interval"/>, each run in its own DI scope, and owns everything the
/// jobs used to repeat: the heartbeat (<c>WorkerHeartbeats</c>), the log of an exception, the backoff
/// after failed runs and stopping with the process. A job only says what one run does.
/// </summary>
/// <remarks>
/// The work itself is kept in PostgreSQL by the services the jobs call (the email outboxes, the
/// feedback rows, the summaries rebuilt from the last final day), so a run that is missed or cut
/// short loses nothing: the next one picks it up. One API instance is assumed.
/// </remarks>
public interface IPeriodicJob
{
    /// <summary>Stable name: the heartbeat and readiness check name and the log's <c>Job</c> field.</summary>
    string Name { get; }

    /// <summary>The regular pause between two runs.</summary>
    TimeSpan Interval { get; }

    /// <summary>
    /// Why the job is off in this configuration (logged once at start, the job never runs and has no
    /// heartbeat), or <see langword="null"/> when it runs.
    /// </summary>
    string? DisabledReason => null;

    /// <summary>One run. <paramref name="services"/> is the run's own scope.</summary>
    Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken);

    /// <summary>
    /// The pause after <paramref name="failedRuns"/> failed runs in a row (at least
    /// <see cref="Interval"/> is always waited). By default the job simply waits its interval.
    /// </summary>
    TimeSpan RetryDelay(int failedRuns) => Interval;
}

/// <summary>What one run of an <see cref="IPeriodicJob"/> reports.</summary>
/// <param name="Failed">
/// The run could not do its work (a service away, an item that failed): the heartbeat records a
/// failure and the next pause follows <see cref="IPeriodicJob.RetryDelay"/>.
/// </param>
public readonly record struct PeriodicJobRun(bool Failed)
{
    public static PeriodicJobRun Succeeded => new(false);

    public static PeriodicJobRun Failure => new(true);
}
