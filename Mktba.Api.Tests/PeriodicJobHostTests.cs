using System.Diagnostics;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Mktba.Api.Infrastructure.BackgroundJobs;
using Mktba.Api.Observability;

namespace Mktba.Api.Tests;

/// <summary>X-08 (#162): the one host every recurring background job runs in.</summary>
public sealed class PeriodicJobHostTests
{
    private static readonly TimeSpan Short = TimeSpan.FromMilliseconds(20);

    [Fact]
    public async Task GivenAJob_WhenTheHostRuns_ThenItRunsAtStartAndAgainAfterEachIntervalAndReportsSuccess()
    {
        var job = new ScriptedJob(Short);
        var heartbeats = new WorkerHeartbeats(TimeProvider.System);

        await RunUntilAsync(job, heartbeats, () => job.Runs >= 3 && heartbeats.Snapshot().Any(h => h.LastSuccessAt is not null));

        var heartbeat = heartbeats.Snapshot().Should().ContainSingle().Subject;
        heartbeat.Name.Should().Be(ScriptedJob.JobName);
        heartbeat.Interval.Should().Be(Short);
        heartbeat.LastSuccessAt.Should().NotBeNull();
        heartbeat.LastRunFailed.Should().BeFalse();
    }

    [Fact]
    public async Task GivenARunThatThrows_WhenTheHostRuns_ThenTheFailureIsRecordedAndTheJobKeepsRunning()
    {
        var job = new ScriptedJob(Short, run => run == 1 ? throw new InvalidOperationException("database away") : PeriodicJobRun.Succeeded);
        var heartbeats = new WorkerHeartbeats(TimeProvider.System);

        await RunUntilAsync(job, heartbeats, () => heartbeats.Snapshot().Any(h => h.LastSuccessAt is not null));

        var heartbeat = heartbeats.Snapshot().Single();
        heartbeat.LastFailureAt.Should().NotBeNull();
        heartbeat.LastSuccessAt.Should().NotBeNull();
    }

    [Fact]
    public async Task GivenARunThatReportsFailure_WhenTheHostRuns_ThenTheHeartbeatShowsTheFailedRun()
    {
        var job = new ScriptedJob(Short, _ => PeriodicJobRun.Failure);
        var heartbeats = new WorkerHeartbeats(TimeProvider.System);

        await RunUntilAsync(job, heartbeats, () => heartbeats.Snapshot().Any(h => h.LastRunFailed));

        var heartbeat = heartbeats.Snapshot().Single();
        heartbeat.LastRunFailed.Should().BeTrue();
        heartbeat.LastSuccessAt.Should().BeNull();
    }

    [Fact]
    public async Task GivenADisabledJob_WhenTheHostStarts_ThenItNeverRunsAndHasNoHeartbeat()
    {
        var job = new ScriptedJob(Short) { Disabled = "not configured" };
        var heartbeats = new WorkerHeartbeats(TimeProvider.System);
        using var host = CreateHost(job, heartbeats);

        await host.StartAsync(CancellationToken.None);
        await Task.Delay(Short * 5);
        await host.StopAsync(CancellationToken.None);

        job.Runs.Should().Be(0);
        heartbeats.Snapshot().Should().BeEmpty();
    }

    [Theory]
    [InlineData(0, 10)]
    [InlineData(1, 10)]
    [InlineData(2, 20)]
    [InlineData(3, 40)]
    public void GivenFailedRunsInARow_WhenComputingThePause_ThenItIsTheRetryDelayButNeverLessThanTheInterval(int failedRuns, int expectedSeconds)
    {
        var job = new ScriptedJob(TimeSpan.FromSeconds(10)) { Backoff = failures => TimeSpan.FromSeconds(5 * Math.Pow(2, failures)) };

        PeriodicJobSchedule.PauseAfter(job, failedRuns).Should().Be(TimeSpan.FromSeconds(expectedSeconds));
    }

    [Fact]
    public void GivenAJobWithoutOwnRetryDelay_WhenItFails_ThenItWaitsItsInterval()
        => PeriodicJobSchedule.PauseAfter(new ScriptedJob(TimeSpan.FromHours(6)), 5).Should().Be(TimeSpan.FromHours(6));

    [Fact]
    public void GivenTheRunningApi_WhenListingHostedServices_ThenEveryRecurringJobHasItsHost()
    {
        using var factory = new MktbaApiFactory();

        var names = factory.Services.GetServices<IHostedService>()
            .Select(service => service.GetType())
            .Where(type => type.IsGenericType && type.GetGenericTypeDefinition() == typeof(PeriodicJobHost<>))
            .Select(type => type.GetGenericArguments()[0].Name)
            .ToList();

        names.Should().BeEquivalentTo(
            nameof(FeedbackDeliveryJob),
            nameof(NotificationEmailJob),
            nameof(ArticleDraftCleanupJob),
            nameof(UploadCleanupJob),
            nameof(ArticleTrashPurgeJob),
            nameof(AnalyticsAggregationJob),
            nameof(SearchVisibilityImportJob));
    }

    private static PeriodicJobHost<ScriptedJob> CreateHost(ScriptedJob job, WorkerHeartbeats heartbeats)
    {
        var services = new ServiceCollection().BuildServiceProvider();
        return new PeriodicJobHost<ScriptedJob>(
            job, services.GetRequiredService<IServiceScopeFactory>(), TimeProvider.System, heartbeats, NullLoggerFactory.Instance);
    }

    private static async Task RunUntilAsync(ScriptedJob job, WorkerHeartbeats heartbeats, Func<bool> reached)
    {
        using var host = CreateHost(job, heartbeats);
        await host.StartAsync(CancellationToken.None);
        var watch = Stopwatch.StartNew();
        while (!reached())
        {
            if (watch.Elapsed > TimeSpan.FromSeconds(10))
            {
                throw new TimeoutException($"The job ran {job.Runs} time(s).");
            }

            await Task.Delay(Short);
        }

        await host.StopAsync(CancellationToken.None);
    }

    private sealed class ScriptedJob(TimeSpan interval, Func<int, PeriodicJobRun>? script = null) : IPeriodicJob
    {
        public const string JobName = "scripted";

        private int _runs;

        public int Runs => Volatile.Read(ref _runs);

        public string? Disabled { get; init; }

        public Func<int, TimeSpan>? Backoff { get; init; }

        public string Name => JobName;

        public TimeSpan Interval => interval;

        public string? DisabledReason => Disabled;

        public TimeSpan RetryDelay(int failedRuns) => Backoff?.Invoke(failedRuns) ?? interval;

        public Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken)
        {
            var run = Interlocked.Increment(ref _runs);
            return Task.FromResult(script?.Invoke(run) ?? PeriodicJobRun.Succeeded);
        }
    }
}
