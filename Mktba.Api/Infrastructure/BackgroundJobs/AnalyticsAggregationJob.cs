using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services.Analytics;

namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// Runs <see cref="AnalyticsAggregationService"/> (N-04, #98) once at start and then every
/// <see cref="AnalyticsOptions.AggregationIntervalMinutes"/>: rebuilds the daily summaries of the
/// days not final yet and removes raw events past the retention. A missed run loses nothing — the
/// next one starts from the last final day.
/// </summary>
public sealed class AnalyticsAggregationJob(IOptions<AnalyticsOptions> options, ILogger<AnalyticsAggregationJob> logger) : IPeriodicJob
{
    public const string HeartbeatName = "analytics-aggregation";

    public string Name => HeartbeatName;

    public TimeSpan Interval => options.Value.AggregationInterval;

    public async Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken)
    {
        var run = await services.GetRequiredService<AnalyticsAggregationService>().RunAsync(cancellationToken);
        if (run.EventsRemoved > 0)
        {
            logger.LogInformation("Removed {Count} raw analytics event(s) past the retention.", run.EventsRemoved);
        }

        return PeriodicJobRun.Succeeded;
    }
}
