namespace Mktba.Application.Configuration;

/// <summary>
/// The <c>SearchVisibility</c> configuration section (N-10, #152): the daily import of impressions,
/// clicks and queries from Yandex Webmaster and Google Search Console. Each engine is imported only
/// when its credentials are set; with <see cref="UseFake"/> both are replaced by generated data
/// (development and e2e).
/// </summary>
public sealed class SearchVisibilityOptions
{
    public const string SectionName = "SearchVisibility";

    /// <summary>False switches the import off whatever else is set.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>
    /// Both engines are replaced by a fake that generates the same numbers for the same day and is
    /// shown as demo data: for development and e2e, never for production.
    /// </summary>
    public bool UseFake { get; set; }

    /// <summary>How often the import runs, in hours (at start, then every so many hours).</summary>
    public int ImportIntervalHours { get; set; } = 24;

    /// <summary>The newest day imported is today (UTC) less this many days: the engines publish a day late.</summary>
    public int LagDays { get; set; } = 2;

    /// <summary>The newest this many days are imported again on every run: the engines revise recent days.</summary>
    public int RefreshDays { get; set; } = 5;

    /// <summary>How many days back a missing day is still fetched (the first run fills them).</summary>
    public int BackfillDays { get; set; } = 90;

    /// <summary>Most queries and most pages kept per engine and day (1 to 5000).</summary>
    public int MaxRowsPerDay { get; set; } = 500;

    /// <summary>Days of imported statistics kept, counted back from today; 0 or less keeps them for ever.</summary>
    public int RetentionDays { get; set; } = 480;

    public YandexWebmasterOptions Yandex { get; set; } = new();

    public GoogleSearchConsoleOptions Google { get; set; } = new();

    public TimeSpan ImportInterval => TimeSpan.FromHours(Math.Max(1, ImportIntervalHours));

    public int Lag => Math.Max(0, LagDays);

    public int Refresh => Math.Max(1, RefreshDays);

    public int Backfill => Math.Max(1, BackfillDays);

    public int MaxRows => Math.Clamp(MaxRowsPerDay, 1, 5000);
}

/// <summary>
/// Yandex Webmaster API v4 (https://yandex.ru/dev/webmaster/doc/ru/): an OAuth token of the account
/// the site is verified in (scope <c>webmaster:hostinfo</c>), that account's user id and the host id.
/// </summary>
public sealed class YandexWebmasterOptions
{
    /// <summary>The OAuth token (secret: environment or <c>appsettings.local.json</c> only).</summary>
    public string? OAuthToken { get; set; }

    /// <summary>The account's user id: <c>GET /v4/user</c> → <c>user_id</c>.</summary>
    public string? UserId { get; set; }

    /// <summary>The host id, for example <c>https:mktba.ru:443</c>: <c>GET /v4/user/{user-id}/hosts</c> → <c>host_id</c>.</summary>
    public string? HostId { get; set; }

    public string Endpoint { get; set; } = "https://api.webmaster.yandex.net";

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(OAuthToken) && !string.IsNullOrWhiteSpace(UserId) && !string.IsNullOrWhiteSpace(HostId)
        && IsHttps(Endpoint);

    internal static bool IsHttps(string? value) => Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps;
}

/// <summary>
/// Google Search Console API (https://developers.google.com/webmaster-tools/v1/searchanalytics/query)
/// through a service account added as a user of the property (scope <see cref="Scope"/>).
/// </summary>
public sealed class GoogleSearchConsoleOptions
{
    public const string Scope = "https://www.googleapis.com/auth/webmasters.readonly";

    /// <summary>The property as Search Console names it: <c>sc-domain:mktba.ru</c> or <c>https://mktba.ru/</c>.</summary>
    public string? SiteUrl { get; set; }

    /// <summary>The service account's e-mail (<c>client_email</c> of its JSON key).</summary>
    public string? ClientEmail { get; set; }

    /// <summary>
    /// The service account's private key (<c>private_key</c> of its JSON key, PEM; line breaks may be
    /// written as <c>\n</c>). Secret: environment or <c>appsettings.local.json</c> only.
    /// </summary>
    public string? PrivateKey { get; set; }

    public string TokenEndpoint { get; set; } = "https://oauth2.googleapis.com/token";

    public string Endpoint { get; set; } = "https://searchconsole.googleapis.com";

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(SiteUrl) && !string.IsNullOrWhiteSpace(ClientEmail) && !string.IsNullOrWhiteSpace(PrivateKey)
        && YandexWebmasterOptions.IsHttps(Endpoint) && YandexWebmasterOptions.IsHttps(TokenEndpoint);
}
