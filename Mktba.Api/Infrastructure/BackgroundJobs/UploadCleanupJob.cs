using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services.Uploads;

namespace Mktba.Api.Infrastructure.BackgroundJobs;

/// <summary>
/// Runs <see cref="UploadCleanupService"/> (U-08, #73) once at start and then every
/// <see cref="UploadCleanupOptions.IntervalHours"/>. The grace period is days long, so the timing
/// only bounds how late a file is marked or removed.
/// </summary>
public sealed class UploadCleanupJob(IOptions<UploadOptions> options) : IPeriodicJob
{
    public const string HeartbeatName = "upload-cleanup";

    public string Name => HeartbeatName;

    public TimeSpan Interval => options.Value.Cleanup.Interval;

    public async Task<PeriodicJobRun> RunAsync(IServiceProvider services, CancellationToken cancellationToken)
    {
        await services.GetRequiredService<UploadCleanupService>().RunAsync(cancellationToken);
        return PeriodicJobRun.Succeeded;
    }
}
