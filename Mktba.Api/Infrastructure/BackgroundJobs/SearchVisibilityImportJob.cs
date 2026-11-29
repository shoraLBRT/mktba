using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services.SearchVisibility;

namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// Runs <see cref="SearchVisibilityImportService"/> (N-10, #152) once at start and then every
/// <see cref="SearchVisibilityOptions.ImportIntervalHours"/>: imports the days of Yandex Webmaster
/// and Google Search Console not stored yet. Off with <c>SearchVisibility:Enabled</c> false or when
/// no engine is connected.
/// </summary>
public sealed class SearchVisibilityImportJob(
    IEnumerable<ISearchVisibilityProvider> providers,
    IOptions<SearchVisibilityOptions> options,
    ILogger<SearchVisibilityImportJob> logger) : IPeriodicJob
{
    public const string HeartbeatName = "search-visibility-import";

    private readonly SearchVisibilityOptions _options = options.Value;

    public string Name => HeartbeatName;

    public TimeSpan Interval => _options.ImportInterval;

    public string? DisabledReason => _options.Enabled && providers.Any(provider => provider.IsConfigured)
        ? null
        : "no search engine is connected (SearchVisibility:Yandex, SearchVisibility:Google).";

    public async Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken)
    {
        var run = await services.GetRequiredService<SearchVisibilityImportService>().RunAsync(cancellationToken);
        logger.LogInformation(
            "Search visibility: {Days} engine-day(s) imported, {Removed} removed past the retention.", run.DaysImported, run.DaysRemoved);
        return new PeriodicJobRun(run.FailedEngines.Count > 0);
    }
}
