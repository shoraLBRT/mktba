using System.Net;
using System.Net.Http.Json;
using System.Text;
using FluentAssertions;
using Mktba.Domain.Entities;

namespace Mktba.Api.Tests;

/// <summary>
/// Input no page of the site sends but anyone can: U+0000, nulls where the contract has values, texts
/// out of all proportion. Each is answered as a bad request or stored cleaned, never with a 500. On
/// PostgreSQL, which refuses U+0000 where the InMemory provider would take it.
/// </summary>
public sealed class MalformedInputEndpointTests : IClassFixture<PostgresApiFactory>
{
    private readonly PostgresApiFactory _factory;

    public MalformedInputEndpointTests(PostgresApiFactory factory) => _factory = factory;

    [Theory]
    [InlineData("/search?q=%00ab")]
    [InlineData("/articles/recent?locale=%00")]
    public async Task GivenANulInTheQueryString_WhenRequested_ThenTheAnswerIsABadRequest(string path)
    {
        var response = await _factory.CreateClient().GetAsync(path);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("/auth/login", """{"email":null,"password":null}""", "email_and_password_required")]
    [InlineData("/auth/register", """{"email":null,"password":null}""", "email_and_password_required")]
    [InlineData("/auth/login", """{"email":"a\u0000@b.test","password":"x\u0000yyyyyyyyyyyyy"}""", "invalid_credentials")]
    public async Task GivenABrokenSignIn_WhenPosted_ThenItIsRefusedWithACode(string path, string json, string code)
    {
        var response = await _factory.CreateClient().PostAsync(path, Json(json));

        ((int)response.StatusCode).Should().BeInRange(400, 499);
        (await ApiJson.ReadCodeAsync(response)).Should().Be(code);
    }

    [Theory]
    [InlineData("""{"title":"т","locale":"ru","paragraphs":[null]}""", "article_paragraph_order_invalid")]
    [InlineData("""{"title":"т","locale":"ru","paragraphs":[{"order":1,"opinions":null}]}""", "article_paragraph_order_invalid")]
    [InlineData("""{"title":"т","locale":"ru","paragraphs":[{"order":1,"opinions":[null]}]}""", "article_paragraph_order_invalid")]
    public async Task GivenNullsInsideAnArticle_WhenCreated_ThenItIsRefusedWithACode(string json, string code)
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        var response = await admin.PostAsync("/articles/content", Json(json));

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ApiJson.ReadCodeAsync(response)).Should().Be(code);
    }

    [Fact]
    public async Task GivenATitleOverTheLimit_WhenCreated_ThenItIsRefused()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        var response = await admin.PostAsJsonAsync("/articles/content", new { title = new string('т', 301), locale = "ru", paragraphs = Array.Empty<object>() });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ApiJson.ReadCodeAsync(response)).Should().Be("article_title_too_long");
    }

    [Fact]
    public async Task GivenANulInATitleAndADraft_WhenSaved_ThenItIsDroppedAndTheRestIsKept()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        var created = await admin.PostAsync("/articles/content", Json("""{"title":"до\u0000после","locale":"ru","paragraphs":[]}"""));
        created.StatusCode.Should().Be(HttpStatusCode.Created);
        (await created.Content.ReadAsStringAsync()).Should().Contain("допосле");

        var draft = await admin.PutAsync("/articles/draft", Json("""{"snapshot":{"a":"x\u0000y","b":"\\u0000"}}"""));
        draft.StatusCode.Should().Be(HttpStatusCode.OK);
        var read = await admin.GetStringAsync("/articles/draft");
        read.Should().Contain("\"xy\"").And.Contain("\"\\\\u0000\"");
    }

    [Fact]
    public async Task GivenNoIds_WhenBulkTrashed_ThenNothingHappens()
    {
        var (admin, _) = await RoleClients.CreateAsync(_factory, UserRole.Admin);

        var response = await admin.PostAsync("/articles/bulk/trash", Json("""{"ids":null}"""));

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    private static StringContent Json(string json) => new(json, Encoding.UTF8, "application/json");
}
