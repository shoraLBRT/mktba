using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Mktba.Application.DTOs;
using Mktba.Application.Services.Feedback;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>
/// F-04 (#163): the admin's feedback inbox over HTTP — a visitor's message found in the list, its
/// contact shown only in the detail, an answer by email queued, sent through the fake sender and
/// audit-logged, and a contact that is not an address refused.
/// </summary>
public sealed class FeedbackAdminEndpointTests : IClassFixture<MktbaApiFactory>
{
    private readonly MktbaApiFactory _factory;

    public FeedbackAdminEndpointTests(MktbaApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GivenMessageWithEmail_WhenAdminAnswers_ThenTheVisitorGetsTheEmailAndTheLogNamesTheMessage()
    {
        var address = $"reader-{Guid.NewGuid():N}@example.com";
        var marker = Guid.NewGuid().ToString("N");
        var id = await SubmitAsync($"Опечатка {marker}", address);
        var (admin, adminId) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        var page = (await admin.GetFromJsonAsync<FeedbackPageDto>($"/admin/feedback?q={marker}&type=ArticleError&status=Pending", ApiJson.Options))!;
        page.Items.Should().ContainSingle(item => item.Id == id && item.HasContact && item.IssueState == null);
        (await admin.GetStringAsync($"/admin/feedback?q={marker}")).Should().NotContain(address);

        var detail = (await admin.GetFromJsonAsync<FeedbackDetailDto>($"/admin/feedback/{id}", ApiJson.Options))!;
        (detail.Contact, detail.ContactIsEmail, detail.DeliveryState).Should().Be((address, true, FeedbackDeliveryState.Pending));

        var response = await admin.PostAsJsonAsync($"/admin/feedback/{id}/replies", new { text = "Спасибо, исправили." });
        response.StatusCode.Should().Be(HttpStatusCode.Accepted);
        using (var scope = _factory.Services.CreateScope())
        {
            await scope.ServiceProvider.GetRequiredService<FeedbackReplyEmailService>().SendDueAsync();
        }

        var email = _factory.Emails.Sent.Single(message => message.To == address);
        email.TextBody.Should().Contain("Спасибо, исправили.").And.Contain(marker);
        var log = (await admin.GetFromJsonAsync<AuditLogPageDto>($"/audit-log?action=FeedbackReplied&actorId={adminId}", ApiJson.Options))!;
        log.Items.Should().ContainSingle().Which.FromValue.Should().Be(id.ToString());
        var replies = (await admin.GetFromJsonAsync<FeedbackDetailDto>($"/admin/feedback/{id}", ApiJson.Options))!.Replies;
        replies.Should().ContainSingle().Which.State.Should().Be(EmailDeliveryState.Sent);
    }

    [Fact]
    public async Task GivenMessengerContact_WhenAdminAnswers_ThenItIsRefusedForManualContact()
    {
        var id = await SubmitAsync("Идея", "t.me/reader");
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        var detail = (await admin.GetFromJsonAsync<FeedbackDetailDto>($"/admin/feedback/{id}", ApiJson.Options))!;
        var response = await admin.PostAsJsonAsync($"/admin/feedback/{id}/replies", new { text = "Ответ" });

        detail.ContactIsEmail.Should().BeFalse();
        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await ApiJson.ReadCodeAsync(response)).Should().Be("feedback_contact_not_email");
        (await admin.GetAsync("/admin/feedback/999999")).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    private async Task<int> SubmitAsync(string text, string contact)
    {
        var response = await _factory.CreateClient().PostAsJsonAsync("/feedback", new { type = "ArticleError", text, contact });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<FeedbackAcceptedDto>(ApiJson.Options))!.Id;
    }
}
