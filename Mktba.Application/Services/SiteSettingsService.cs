using System.Text.RegularExpressions;
using Mktba.Application.DTOs;
using Mktba.Application.Exceptions;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Services;

/// <summary>
/// The site's settings an admin edits at runtime (A-08, #149): name, description, the Metrika counter,
/// webmaster verification codes and robots.txt additions. Only validated plain values are stored —
/// never script or HTML; the SSR server renders them with its own templates (and caches them), and
/// a value left empty keeps the deployment's default. Every changed value is an entry of the audit log
/// (<see cref="AuditAction.SiteSettingChanged"/>).
/// </summary>
public class SiteSettingsService
{
    public const int SiteNameMaxLength = 60;
    public const int DescriptionMaxLength = 160;
    public const int RobotsRuleMaxLength = 200;
    public const int MaxRobotsRules = 20;
    private const long MaxMetrikaCounterId = 99_999_999_999;

    /// <summary>A token as Yandex and Google issue them; the same rule as the SSR server's.</summary>
    private static readonly Regex VerificationToken = new("^[A-Za-z0-9_-]{1,128}$", RegexOptions.CultureInvariant);

    /// <summary>A robots.txt path: no spaces, no line breaks, nothing that could start another directive.</summary>
    private static readonly Regex RobotsPath = new(@"^/[A-Za-z0-9/_\-.~*$%?=&]*$", RegexOptions.CultureInvariant);

    private readonly SiteSettingsRepository _settings;
    private readonly AuditLogRepository _auditLog;
    private readonly TimeProvider _clock;

    public SiteSettingsService(SiteSettingsRepository settings, AuditLogRepository auditLog, TimeProvider clock)
    {
        _settings = settings;
        _auditLog = auditLog;
        _clock = clock;
    }

    /// <summary>The stored settings; all defaults while an admin has saved none.</summary>
    public async Task<SiteSettingsDto> GetAsync(CancellationToken cancellationToken = default)
        => ToDto(await _settings.GetReadOnlyAsync(cancellationToken) ?? new SiteSettings());

    /// <summary>Replaces the settings with validated values; blank strings are stored as null (the default).</summary>
    /// <param name="actorId">The admin saving, recorded in the audit log.</param>
    /// <exception cref="ValidationException">site_name_invalid, site_description_invalid, metrika_counter_invalid, site_verification_invalid, robots_rule_invalid, robots_rules_too_many.</exception>
    public async Task<SiteSettingsDto> UpdateAsync(SiteSettingsDto request, int? actorId = null, CancellationToken cancellationToken = default)
    {
        var next = Validate(request);
        var settings = await _settings.GetAsync(cancellationToken);
        if (settings is null)
        {
            settings = new SiteSettings();
            await _settings.AddAsync(settings);
        }

        var now = _clock.GetUtcNow().UtcDateTime;
        void Audit(string key, string? from, string? to)
        {
            if (!string.Equals(from, to, StringComparison.Ordinal))
            {
                // The setting's key is FromValue, its new value ToValue (null: back to the default).
                _auditLog.Add(DirectoryAudit.Entry(AuditAction.SiteSettingChanged, actorId, now, key, to));
            }
        }

        Audit("siteName", settings.SiteName, next.SiteName);
        Audit("descriptionRu", settings.DescriptionRu, next.DescriptionRu);
        Audit("descriptionEn", settings.DescriptionEn, next.DescriptionEn);
        Audit("metrikaCounterId", settings.MetrikaCounterId?.ToString(), next.MetrikaCounterId?.ToString());
        Audit("yandexVerification", settings.YandexVerification, next.YandexVerification);
        Audit("googleVerification", settings.GoogleVerification, next.GoogleVerification);
        Audit("closeFromIndexing", settings.CloseFromIndexing ? "true" : "false", next.CloseFromIndexing ? "true" : "false");
        Audit("robotsDisallow", JoinRules(settings.RobotsDisallow), JoinRules(next.RobotsDisallow));

        settings.SiteName = next.SiteName;
        settings.DescriptionRu = next.DescriptionRu;
        settings.DescriptionEn = next.DescriptionEn;
        settings.MetrikaCounterId = next.MetrikaCounterId;
        settings.YandexVerification = next.YandexVerification;
        settings.GoogleVerification = next.GoogleVerification;
        settings.CloseFromIndexing = next.CloseFromIndexing;
        settings.RobotsDisallow = next.RobotsDisallow;
        await _settings.SaveChangesAsync();
        return ToDto(settings);
    }

    private static SiteSettings Validate(SiteSettingsDto request)
    {
        var siteName = Blank(request.SiteName);
        if (siteName is not null && (siteName.Length > SiteNameMaxLength || siteName.Any(char.IsControl)))
        {
            throw new ValidationException(AppErrors.SiteNameInvalid(SiteNameMaxLength));
        }

        var metrika = request.MetrikaCounterId;
        if (metrika is not null && (metrika <= 0 || metrika > MaxMetrikaCounterId))
        {
            throw new ValidationException(AppErrors.MetrikaCounterInvalid);
        }

        var rules = (request.RobotsDisallow ?? [])
            .Select(rule => rule?.Trim() ?? string.Empty)
            .Where(rule => rule.Length > 0)
            .Distinct(StringComparer.Ordinal)
            .ToList();
        if (rules.Count > MaxRobotsRules)
        {
            throw new ValidationException(AppErrors.RobotsRulesTooMany(MaxRobotsRules));
        }

        if (rules.Any(rule => rule.Length > RobotsRuleMaxLength || !RobotsPath.IsMatch(rule)))
        {
            throw new ValidationException(AppErrors.RobotsRuleInvalid(RobotsRuleMaxLength));
        }

        return new SiteSettings
        {
            SiteName = siteName,
            DescriptionRu = Description(request.DescriptionRu),
            DescriptionEn = Description(request.DescriptionEn),
            MetrikaCounterId = metrika,
            YandexVerification = Token(request.YandexVerification),
            GoogleVerification = Token(request.GoogleVerification),
            CloseFromIndexing = request.CloseFromIndexing,
            RobotsDisallow = rules.Count == 0 ? null : string.Join('\n', rules),
        };
    }

    private static string? Description(string? value)
    {
        var description = Blank(value);
        if (description is not null && (description.Length > DescriptionMaxLength || description.Any(char.IsControl)))
        {
            throw new ValidationException(AppErrors.SiteDescriptionInvalid(DescriptionMaxLength));
        }

        return description;
    }

    private static string? Token(string? value)
    {
        var token = Blank(value);
        if (token is not null && !VerificationToken.IsMatch(token))
        {
            throw new ValidationException(AppErrors.SiteVerificationInvalid);
        }

        return token;
    }

    private static string? Blank(string? value)
    {
        var trimmed = value?.Trim();
        return string.IsNullOrEmpty(trimmed) ? null : trimmed;
    }

    private static string? JoinRules(string? stored) => stored?.Replace('\n', ' ');

    private static List<string> Rules(string? stored)
        => string.IsNullOrEmpty(stored) ? [] : stored.Split('\n', StringSplitOptions.RemoveEmptyEntries).ToList();

    private static SiteSettingsDto ToDto(SiteSettings settings) => new(
        settings.SiteName,
        settings.DescriptionRu,
        settings.DescriptionEn,
        settings.MetrikaCounterId,
        settings.YandexVerification,
        settings.GoogleVerification,
        settings.CloseFromIndexing,
        Rules(settings.RobotsDisallow));
}
