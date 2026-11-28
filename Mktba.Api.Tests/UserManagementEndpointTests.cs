using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Mktba.Application.DTOs;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>U-10 (#136): the admin blocks and unblocks users and gives an unused invite a new code.</summary>
public sealed class UserManagementEndpointTests : IClassFixture<MktbaApiFactory>
{
    private readonly MktbaApiFactory _factory;

    public UserManagementEndpointTests(MktbaApiFactory factory) => _factory = factory;

    [Fact]
    public async Task GivenASignedInAuthor_WhenAnAdminBlocksThem_ThenTheirTokenStopsWorkingAndTheyCannotSignInUntilUnblocked()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var (author, authorId) = await RoleClients.CreateAsync(_factory, UserRole.Author);
        var email = (await author.GetFromJsonAsync<CurrentUserDto>("/auth/me", ApiJson.Options))!.Email;

        var blocked = await admin.PostAsync($"/users/{authorId}/block", null);

        blocked.StatusCode.Should().Be(HttpStatusCode.OK);
        (await blocked.Content.ReadFromJsonAsync<UserSummaryDto>(ApiJson.Options))!.BlockedAtUtc.Should().NotBeNull();
        (await author.GetAsync("/auth/me")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        await ShouldBeErrorAsync(await LoginAsync(email), HttpStatusCode.BadRequest, "account_blocked");
        var users = await admin.GetFromJsonAsync<List<UserSummaryDto>>("/users/", ApiJson.Options);
        users!.Single(u => u.Id == authorId).BlockedAtUtc.Should().NotBeNull();

        (await admin.PostAsync($"/users/{authorId}/unblock", null)).StatusCode.Should().Be(HttpStatusCode.OK);

        (await LoginAsync(email)).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GivenAnAdmin_WhenBlockingThemselvesOrAnUnknownUser_ThenItIsRefused()
    {
        var (admin, adminId) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        await ShouldBeErrorAsync(await admin.PostAsync($"/users/{adminId}/block", null), HttpStatusCode.BadRequest, "user_block_self");
        await ShouldBeErrorAsync(await admin.PostAsync("/users/987654/block", null), HttpStatusCode.NotFound, "user_not_found");
        (await admin.GetAsync("/auth/me")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task GivenAnActiveInvite_WhenReissued_ThenTheOldCodeIsRefusedAndTheNewOneRegisters()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);
        var first = await ReadInviteAsync(await admin.PostAsJsonAsync("/invites/", new { Role = "Author" }));

        var second = await ReadInviteAsync(await admin.PostAsJsonAsync($"/invites/{first.Id}/reissue", new { LifetimeHours = 72 }));

        second.Id.Should().Be(first.Id);
        await ShouldBeErrorAsync(await RegisterAsync(first.Token), HttpStatusCode.BadRequest, "invite_not_found");
        (await RegisterAsync(second.Token)).StatusCode.Should().Be(HttpStatusCode.OK);
        await ShouldBeErrorAsync(await admin.PostAsJsonAsync($"/invites/{first.Id}/reissue", new { }), HttpStatusCode.BadRequest, "invite_used");
        await ShouldBeErrorAsync(await admin.PostAsJsonAsync("/invites/987654/reissue", new { }), HttpStatusCode.NotFound, "invite_not_found");
    }

    private Task<HttpResponseMessage> LoginAsync(string email)
        => _factory.CreateClient().PostAsJsonAsync("/auth/login", new { Email = email, Password = RoleClients.Password });

    private Task<HttpResponseMessage> RegisterAsync(string token)
        => _factory.CreateClient().PostAsJsonAsync(
            "/auth/register", new { Email = $"invited-{Guid.NewGuid():N}@mktba.test", Password = RoleClients.Password, InviteToken = token });

    private static async Task<InviteCreatedDto> ReadInviteAsync(HttpResponseMessage response)
    {
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<InviteCreatedDto>(ApiJson.Options))!;
    }

    private static async Task ShouldBeErrorAsync(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        response.StatusCode.Should().Be(status);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        body.RootElement.GetProperty("code").GetString().Should().Be(code);
    }
}
