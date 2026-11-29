using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services.Feedback;

namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// Looks at the feedback queue every <see cref="FeedbackDeliveryOptions.PollIntervalSeconds"/> and
/// delivers what is due (F-02, #67), then reads the state of issues checked long enough ago (F-04,
/// #163). While GitHub is unavailable the pause doubles with every failed look, up to
/// <see cref="FeedbackDeliveryOptions.RetryMaxSeconds"/>. Without a configured GitHub App the job does
/// not start: feedback is stored and waits as <c>Pending</c>.
/// </summary>
public sealed class FeedbackDeliveryJob(IFeedbackIssueTracker tracker, IOptions<FeedbackOptions> options) : IPeriodicJob
{
    public const string HeartbeatName = "feedback-delivery";

    private readonly FeedbackDeliveryOptions _options = options.Value.Delivery;

    public string Name => HeartbeatName;

    public TimeSpan Interval => TimeSpan.FromSeconds(Math.Max(1, _options.PollIntervalSeconds));

    public string? DisabledReason => tracker.IsConfigured
        ? null
        : "the GitHub App is not configured (Feedback:GitHub). Feedback is stored and stays pending.";

    public TimeSpan RetryDelay(int failedRuns) => _options.RetryDelay(failedRuns);

    public async Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken)
    {
        var delivery = services.GetRequiredService<FeedbackDeliveryService>();
        var run = await delivery.DeliverDueAsync(cancellationToken);
        if (!run.TrackerUnavailable)
        {
            // F-04 (#163): the issues' states for the admin's list, read here and never on a page view.
            run = await delivery.RefreshIssueStatusesAsync(cancellationToken);
        }

        return new PeriodicJobRun(run.TrackerUnavailable);
    }
}
