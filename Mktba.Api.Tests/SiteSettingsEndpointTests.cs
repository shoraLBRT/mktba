using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Mktba.Application.DTOs;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>
/// A-08 (#149): an admin edits the site's settings, the SSR server reads them anonymously, every
/// changed setting is an entry of the audit log, and only validated plain values are accepted.
/// The values are fakes, never a real counter or verification code.
/// </summary>
public abstract class SiteSettingsEndpointTests
{
    private readonly MktbaApiFactory _factory;

    protected SiteSettingsEndpointTests(MktbaApiFactory factory)
    {
        _factory = factory;
    }

    private static SiteSettingsDto Defaults => new(null, null, null, null, null, null, false, []);

    [Fact]
    public async Task GivenAdmin_WhenSavingSettings_ThenThePublicReadReturnsThemAndTheLogNamesEachChange()
    {
        var (admin, adminId) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        (await admin.PutAsJsonAsync("/admin/site-settings", Defaults)).EnsureSuccessStatusCode();

        var saved = Defaults with
        {
            SiteName = "  Тестовый сайт ",
            DescriptionEn = "A test description",
            MetrikaCounterId = 12345678,
            YandexVerification = "fake-yandex_token",
            CloseFromIndexing = true,
            RobotsDisallow = ["/private", " ", "/drafts/*", "/private"],
        };
        var response = await admin.PutAsJsonAsync("/admin/site-settings", saved);
        response.EnsureSuccessStatusCode();

        var expected = saved with { SiteName = "Тестовый сайт", RobotsDisallow = ["/private", "/drafts/*"] };
        (await response.Content.ReadFromJsonAsync<SiteSettingsDto>(ApiJson.Options)).Should().BeEquivalentTo(expected);
        var anonymous = await _factory.CreateClient().GetFromJsonAsync<SiteSettingsDto>("/seo/site-settings", ApiJson.Options);
        anonymous.Should().BeEquivalentTo(expected);

        var log = await admin.GetFromJsonAsync<AuditLogPageDto>(
            $"/audit-log?action=SiteSettingChanged&actorId={adminId}&pageSize=100", ApiJson.Options);
        log!.Items.Select(entry => (entry.FromValue, entry.ToValue)).Should().Contain(
        [
            ("siteName", "Тестовый сайт"),
            ("descriptionEn", "A test description"),
            ("metrikaCounterId", "12345678"),
            ("yandexVerification", "fake-yandex_token"),
            ("closeFromIndexing", "true"),
            ("robotsDisallow", "/private /drafts/*"),
        ]);
        log.Items.Should().NotContain(entry => entry.FromValue == "googleVerification" || entry.FromValue == "descriptionRu");

        (await admin.PutAsJsonAsync("/admin/site-settings", Defaults)).EnsureSuccessStatusCode();
        var cleared = await admin.GetFromJsonAsync<AuditLogPageDto>(
            $"/audit-log?action=SiteSettingChanged&actorId={adminId}&pageSize=100", ApiJson.Options);
        cleared!.Items.First(entry => entry.FromValue == "siteName").ToValue.Should().BeNull("a cleared setting goes back to the default");
        (await admin.GetFromJsonAsync<SiteSettingsDto>("/admin/site-settings", ApiJson.Options)).Should().BeEquivalentTo(Defaults);
    }

    [Theory]
    [InlineData("siteName", "<script>\n</script>", "site_name_invalid")]
    [InlineData("descriptionRu", "line one\nline two", "site_description_invalid")]
    [InlineData("yandexVerification", "<meta content=x>", "site_verification_invalid")]
    [InlineData("googleVerification", "token with spaces", "site_verification_invalid")]
    public async Task GivenAnInvalidText_WhenSaving_ThenItIsRefused(string field, string value, string code)
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var body = new Dictionary<string, object?> { ["closeFromIndexing"] = false, ["robotsDisallow"] = Array.Empty<string>(), [field] = value };

        await ShouldBeErrorAsync(await admin.PutAsJsonAsync("/admin/site-settings", body), code);
    }

    [Fact]
    public async Task GivenInvalidCountersOrRobotsRules_WhenSaving_ThenTheyAreRefused()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        await ShouldBeErrorAsync(await admin.PutAsJsonAsync("/admin/site-settings", Defaults with { MetrikaCounterId = 0 }), "metrika_counter_invalid");
        await ShouldBeErrorAsync(
            await admin.PutAsJsonAsync("/admin/site-settings", Defaults with { MetrikaCounterId = 100_000_000_000 }), "metrika_counter_invalid");
        await ShouldBeErrorAsync(
            await admin.PutAsJsonAsync("/admin/site-settings", Defaults with { RobotsDisallow = ["private"] }), "robots_rule_invalid");
        await ShouldBeErrorAsync(
            await admin.PutAsJsonAsync("/admin/site-settings", Defaults with { RobotsDisallow = ["/a\nAllow: /"] }), "robots_rule_invalid");
        await ShouldBeErrorAsync(
            await admin.PutAsJsonAsync("/admin/site-settings", Defaults with { RobotsDisallow = Enumerable.Range(0, 21).Select(i => $"/p{i}").ToList() }),
            "robots_rules_too_many");
    }

    [Fact]
    public async Task GivenAnAuthor_WhenReadingOrSavingTheAdminSettings_ThenItIsForbidden()
    {
        var (author, _) = await RoleClients.CreateAsync(_factory, UserRole.Author);

        (await author.GetAsync("/admin/site-settings")).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await author.PutAsJsonAsync("/admin/site-settings", Defaults)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    private static async Task ShouldBeErrorAsync(HttpResponseMessage response, string code)
    {
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        body.RootElement.GetProperty("code").GetString().Should().Be(code);
    }

    /// <summary>On the InMemory provider.</summary>
    public sealed class InMemory(MktbaApiFactory factory) : SiteSettingsEndpointTests(factory), IClassFixture<MktbaApiFactory>;

    /// <summary>On a real PostgreSQL database (X-07, #161).</summary>
    public sealed class OnPostgres(PostgresApiFactory factory) : SiteSettingsEndpointTests(factory), IClassFixture<PostgresApiFactory>;
}
