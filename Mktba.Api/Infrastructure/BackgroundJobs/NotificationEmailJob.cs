using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services.Accounts;
using Mktba.Application.Services.Feedback;
using Mktba.Application.Services.Notifications;

namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// Looks at the email outboxes every <see cref="EmailDeliveryOptions.PollIntervalSeconds"/> and sends
/// what is due (V-09, #125): account emails (confirmation, password reset; U-05 #126) first, then the
/// admins' answers to feedback (F-04, #163), then the notifications. While the mail server is
/// unavailable the pause doubles with every failed look, up to
/// <see cref="EmailDeliveryOptions.RetryMaxSeconds"/>. Without a configured server it still runs: the
/// emails go to the log (<c>LogEmailSender</c>) and leave the outbox.
/// </summary>
public sealed class NotificationEmailJob : IPeriodicJob
{
    public const string HeartbeatName = "notification-email";

    private readonly EmailDeliveryOptions _delivery;

    public NotificationEmailJob(IOptions<EmailOptions> options, ILogger<NotificationEmailJob> logger)
    {
        _delivery = options.Value.Delivery;
        if (!options.Value.SendsThroughSmtp)
        {
            logger.LogInformation("Notification emails go to the log: no mail server is configured (Email:Smtp, Email:SiteUrl).");
        }
    }

    public string Name => HeartbeatName;

    public TimeSpan Interval => TimeSpan.FromSeconds(Math.Max(1, _delivery.PollIntervalSeconds));

    public TimeSpan RetryDelay(int failedRuns) => _delivery.RetryDelay(failedRuns);

    public async Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken)
    {
        // Account emails first: someone is waiting for the link. A server that is away for them is
        // away for the rest too.
        var run = await services.GetRequiredService<AccountEmailService>().SendDueAsync(cancellationToken);
        if (!run.ServerUnavailable)
        {
            run = await services.GetRequiredService<FeedbackReplyEmailService>().SendDueAsync(cancellationToken);
        }

        if (!run.ServerUnavailable)
        {
            run = await services.GetRequiredService<NotificationEmailService>().SendDueAsync(cancellationToken);
        }

        return new PeriodicJobRun(run.ServerUnavailable);
    }
}
