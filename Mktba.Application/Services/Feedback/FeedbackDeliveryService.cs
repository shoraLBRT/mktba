using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services.Feedback;

/// <summary>
/// Turns stored feedback into issues (F-02, #67). The <c>FeedbackMessages</c> table is the queue,
/// so pending messages survive a restart.
/// <para>
/// One attempt: the row's <see cref="FeedbackMessage.Attempts"/> is incremented and its next
/// attempt scheduled and saved <em>before</em> the tracker is called (the counter is a concurrency
/// token, so a second worker loses the row). From the second attempt on, the tracker is first
/// searched for the row's marker and an issue found there is taken as the delivery — that is what
/// keeps an attempt cut off between "GitHub created the issue" and "the row was saved" from
/// producing a second issue. The remaining window: more than 300 issues changed in the repository
/// since the message arrived, or the marker edited out of the issue.
/// </para>
/// <para>
/// A failure that is not about the message (<see cref="FeedbackTrackerFailure.Unavailable"/>) leaves
/// it pending with a doubling delay and no limit of attempts, and ends the run: the other messages
/// would fail the same way. A message the tracker rejects becomes <see cref="FeedbackDeliveryState.Failed"/>.
/// </para>
/// </summary>
public class FeedbackDeliveryService
{
    /// <summary>How far back before the message the marker search starts: clocks of the site and the tracker differ.</summary>
    private static readonly TimeSpan MarkerSearchMargin = TimeSpan.FromMinutes(5);

    private readonly FeedbackRepository _feedback;
    private readonly IFeedbackIssueTracker _tracker;
    private readonly FeedbackDeliveryOptions _options;
    private readonly string? _siteUrl;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<FeedbackDeliveryService> _logger;

    public FeedbackDeliveryService(
        FeedbackRepository feedback,
        IFeedbackIssueTracker tracker,
        IOptions<FeedbackOptions> options,
        TimeProvider timeProvider,
        ILogger<FeedbackDeliveryService> logger)
    {
        _feedback = feedback;
        _tracker = tracker;
        _options = options.Value.Delivery;
        _siteUrl = options.Value.SiteUrl;
        _timeProvider = timeProvider;
        _logger = logger;
    }

    /// <summary>
    /// Tries every pending message whose time has come, the longest-waiting first, up to the batch
    /// size. Does nothing while the tracker is not configured.
    /// </summary>
    public async Task<FeedbackDeliveryRun> DeliverDueAsync(CancellationToken cancellationToken = default)
    {
        if (!_tracker.IsConfigured)
        {
            return new FeedbackDeliveryRun(0, false);
        }

        var dueIds = await _feedback.GetDueIdsAsync(_timeProvider.GetUtcNow().UtcDateTime, Math.Max(1, _options.BatchSize), cancellationToken);
        var delivered = 0;
        foreach (var id in dueIds)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var outcome = await DeliverAsync(id, cancellationToken);
            _feedback.ClearTracking();
            if (outcome == Outcome.Delivered)
            {
                delivered++;
            }
            else if (outcome == Outcome.TrackerUnavailable)
            {
                return new FeedbackDeliveryRun(delivered, true);
            }
        }

        return new FeedbackDeliveryRun(delivered, false);
    }

    /// <summary>
    /// Reads the state and labels of the issues whose last check is old enough (F-04, #163), up to
    /// <see cref="FeedbackDeliveryOptions.StatusBatchSize"/>; the admin's list shows what was read last.
    /// An unavailable tracker ends the run; the rows keep their old state and are asked again next time.
    /// </summary>
    public async Task<FeedbackDeliveryRun> RefreshIssueStatusesAsync(CancellationToken cancellationToken = default)
    {
        if (!_tracker.IsConfigured)
        {
            return new FeedbackDeliveryRun(0, false);
        }

        var now = _timeProvider.GetUtcNow().UtcDateTime;
        var dueIds = await _feedback.GetStatusDueIdsAsync(
            now - TimeSpan.FromMinutes(Math.Max(1, _options.StatusRefreshMinutes)),
            now - TimeSpan.FromHours(Math.Max(1, _options.ClosedStatusRefreshHours)),
            Math.Max(1, _options.StatusBatchSize),
            cancellationToken);
        var refreshed = 0;
        foreach (var id in dueIds)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var message = await _feedback.GetTrackedAsync(id, cancellationToken);
            if (message?.GitHubIssueNumber is not { } number)
            {
                continue;
            }

            FeedbackIssueStatus? status;
            try
            {
                status = await _tracker.GetStatusAsync(number, cancellationToken);
            }
            catch (FeedbackTrackerException exception)
            {
                _logger.LogWarning("The state of the issue of feedback {FeedbackId} was not read: {Error}", message.Id, exception.Message);
                _feedback.ClearTracking();
                return new FeedbackDeliveryRun(refreshed, true);
            }

            message.IssueState = status is null ? FeedbackIssueState.Missing : status.IsOpen ? FeedbackIssueState.Open : FeedbackIssueState.Closed;
            message.IssueLabels = status is null || status.Labels.Count == 0
                ? null
                : Truncate(string.Join('\n', status.Labels), FeedbackMessage.IssueLabelsMaxLength);
            message.IssueCheckedAtUtc = _timeProvider.GetUtcNow().UtcDateTime;
            await _feedback.SaveChangesAsync(CancellationToken.None);
            _feedback.ClearTracking();
            refreshed++;
        }

        return new FeedbackDeliveryRun(refreshed, false);
    }

    private async Task<Outcome> DeliverAsync(int id, CancellationToken cancellationToken)
    {
        var message = await _feedback.GetForDeliveryAsync(id, cancellationToken);
        if (message is null || message.DeliveryState != FeedbackDeliveryState.Pending)
        {
            return Outcome.Skipped;
        }

        var now = _timeProvider.GetUtcNow().UtcDateTime;
        message.Attempts++;
        message.LastAttemptAtUtc = now;
        message.NextAttemptAtUtc = now + _options.RetryDelay(message.Attempts);
        try
        {
            await _feedback.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Outcome.Skipped;
        }

        var outcome = Outcome.Delivered;
        try
        {
            var issue = message.Attempts > 1
                ? await _tracker.FindByMarkerAsync(
                    FeedbackIssueFormatter.Marker(message.DeliveryKey), message.CreatedAtUtc - MarkerSearchMargin, cancellationToken)
                : null;
            issue ??= await CreateIssueAsync(message, cancellationToken);

            message.DeliveryState = FeedbackDeliveryState.Delivered;
            message.DeliveredAtUtc = _timeProvider.GetUtcNow().UtcDateTime;
            message.GitHubIssueNumber = issue.Number;
            message.GitHubIssueUrl = Truncate(issue.Url, FeedbackMessage.IssueUrlMaxLength);
            message.LastError = null;
        }
        catch (FeedbackTrackerException exception)
        {
            message.LastError = Truncate(exception.Message, FeedbackMessage.LastErrorMaxLength);
            if (exception.Failure == FeedbackTrackerFailure.Rejected)
            {
                message.DeliveryState = FeedbackDeliveryState.Failed;
                outcome = Outcome.Rejected;
                _logger.LogError("Feedback {FeedbackId} was rejected and will not be retried: {Error}", message.Id, exception.Message);
            }
            else
            {
                outcome = Outcome.TrackerUnavailable;
                _logger.LogWarning(
                    "Feedback {FeedbackId} was not delivered (attempt {Attempt}), next try at {NextAttemptAtUtc:o}: {Error}",
                    message.Id,
                    message.Attempts,
                    message.NextAttemptAtUtc,
                    exception.Message);
            }
        }

        // Not cancellable: once the tracker has answered, the answer must reach the row.
        await _feedback.SaveChangesAsync(CancellationToken.None);
        return outcome;
    }

    private async Task<FeedbackIssueRef> CreateIssueAsync(FeedbackMessage message, CancellationToken cancellationToken)
    {
        // The repository is public: only a published article is named.
        var articleTitle = message.Article is { Status: ArticleStatus.Published } article ? article.Title : null;
        var mazhabName = message.Mazhab is null ? null : await _feedback.FindSystemSchoolNameAsync(message.Mazhab, cancellationToken);
        var place = await PlaceAsync(message, cancellationToken);
        return await _tracker.CreateAsync(
            FeedbackIssueFormatter.Title(message, articleTitle),
            FeedbackIssueFormatter.Body(message, articleTitle, mazhabName, place),
            FeedbackIssueFormatter.Labels,
            cancellationToken);
    }

    /// <summary>The paragraph link and opinion of an F-05 message; a link only for a published article.</summary>
    private async Task<FeedbackIssuePlace?> PlaceAsync(FeedbackMessage message, CancellationToken cancellationToken)
    {
        if (message.ParagraphId is not int paragraphId)
        {
            return null;
        }

        var link = message.Article is { Status: ArticleStatus.Published } article
            ? FeedbackIssueFormatter.ParagraphLink(article.Locale, article.Slug, paragraphId, _siteUrl)
            : null;
        var schools = message.OpinionId is int opinionId
            ? string.Join(", ", await _feedback.GetOpinionSchoolNamesAsync(opinionId, cancellationToken))
            : null;
        return new FeedbackIssuePlace(link, string.IsNullOrEmpty(schools) ? null : schools);
    }

    private static string Truncate(string value, int maxLength) => value.Length > maxLength ? value[..maxLength] : value;

    private enum Outcome
    {
        Delivered,
        Skipped,
        Rejected,
        TrackerUnavailable,
    }
}

/// <param name="Delivered">Messages that got their issue in this run (or, for a status run, whose issue state was read).</param>
/// <param name="TrackerUnavailable">The run stopped early because the tracker could not be used.</param>
public sealed record FeedbackDeliveryRun(int Delivered, bool TrackerUnavailable);
