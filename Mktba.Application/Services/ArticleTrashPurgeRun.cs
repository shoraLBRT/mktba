namespace Mktba.Application.Services;

/// <summary>What one run of the trash purge did (#355).</summary>
/// <param name="Purged">Articles deleted for good.</param>
/// <param name="Failed">Expired articles whose purge failed; the next run tries them again.</param>
/// <param name="FirstError">The first failure, for the log.</param>
public sealed record ArticleTrashPurgeRun(int Purged, int Failed, Exception? FirstError = null);
