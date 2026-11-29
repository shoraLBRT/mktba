using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mktba.Application.DTOs;
using Mktba.Application.Services.Analytics;
using Mktba.Application.Services.SearchVisibility;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Tests;

/// <summary>
/// N-10 (#152): the search visibility of the dashboard and of an article, read from the imported
/// days. The same scenarios run on the InMemory provider and on PostgreSQL, where the sums are SQL.
/// </summary>
public abstract class SearchVisibilityScenarios : IAsyncLifetime
{
    private static readonly DateOnly Today = new(2026, 11, 20);
    private static readonly DateTime Now = Today.ToDateTime(new TimeOnly(4, 0), DateTimeKind.Utc);

    private readonly string _key = Guid.NewGuid().ToString("N")[..8];

    protected abstract MktbaDbContext CreateContext();

    public async Task InitializeAsync()
    {
        await using var context = CreateContext();
        context.SearchVisibilityRows.RemoveRange(await context.SearchVisibilityRows.ToListAsync());
        context.SearchVisibilityDays.RemoveRange(await context.SearchVisibilityDays.ToListAsync());
        await context.SaveChangesAsync();
    }

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task GetAsync_GivenNothingImported_ListsBothEnginesWithTheirConnectionAndZeros()
    {
        var result = await GetAsync(7, new FakeSearchVisibilityProvider(SearchEngine.Google));

        result.Days.Should().Be(7);
        result.From.Should().Be(Today.AddDays(-6));
        result.Engines.Select(e => (e.Engine, e.Connected, e.Demo)).Should().Equal(
            (SearchEngine.Yandex, false, false),
            (SearchEngine.Google, true, true));
        result.Engines.Should().AllSatisfy(e =>
        {
            e.Totals.Should().Be(new SearchVisibilityTotalsDto(0, 0, null, null));
            e.LastImportedDay.Should().BeNull();
            e.ImportedAtUtc.Should().BeNull();
            e.TopQueries.Should().BeEmpty();
            e.TopPages.Should().BeEmpty();
        });
    }

    [Fact]
    public async Task GetAsync_GivenImportedDays_SumsThePeriodComparesItAndWeightsThePositionByImpressions()
    {
        await using (var context = CreateContext())
        {
            context.SearchVisibilityDays.AddRange(
                Day(SearchEngine.Yandex, Today.AddDays(-2), 300, 30, 4.0),
                Day(SearchEngine.Yandex, Today.AddDays(-3), 100, 10, 8.0),
                Day(SearchEngine.Yandex, Today.AddDays(-8), 50, 1, 20.0),
                Day(SearchEngine.Google, Today.AddDays(-2), 10, 0, null));
            await context.SaveChangesAsync();
        }

        var result = await GetAsync(7);

        var yandex = result.Engines[0];
        yandex.Totals.Impressions.Should().Be(400);
        yandex.Totals.Clicks.Should().Be(40);
        yandex.Totals.Ctr.Should().BeApproximately(0.1, 1e-9);
        yandex.Totals.Position.Should().BeApproximately(5.0, 1e-9, "(300·4 + 100·8) / 400");
        yandex.Previous.Totals.Should().Be(new SearchVisibilityTotalsDto(50, 1, 0.02, 20.0));
        yandex.LastImportedDay.Should().Be(Today.AddDays(-2));
        yandex.ImportedAtUtc.Should().Be(Now);
        result.Engines[1].Totals.Should().Be(new SearchVisibilityTotalsDto(10, 0, 0, null));
    }

    [Fact]
    public async Task GetAsync_GivenQueriesAndPages_ListsTheMostShownWithTheirArticles()
    {
        int articleId;
        await using (var context = CreateContext())
        {
            var article = new Article { Title = "Намаз " + _key, Slug = "namaz-" + _key, Status = ArticleStatus.Published };
            context.Articles.Add(article);
            await context.SaveChangesAsync();
            articleId = article.Id;
            context.SearchVisibilityRows.AddRange(
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Query, "намаз", 100, 10, 2.0),
                Row(Today.AddDays(-2), SearchVisibilityRowKind.Query, "намаз", 300, 20, 6.0),
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Query, "закят", 400, 1, null),
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Query, "пост", 400, 5, 3.0),
                Row(Today.AddDays(-20), SearchVisibilityRowKind.Query, "вне периода", 9000, 900, 1.0),
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Page, "/namaz-" + _key, 50, 5, 4.0, articleId),
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Page, "/", 80, 8, 1.0),
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Page, "/gone", 10, 1, 9.0, articleId + 100_000));
            await context.SaveChangesAsync();
        }

        var yandex = (await GetAsync(7)).Engines[0];

        yandex.TopQueries.Select(q => q.Query).Should().Equal("намаз", "пост", "закят");
        var namaz = yandex.TopQueries[0];
        namaz.Impressions.Should().Be(400);
        namaz.Clicks.Should().Be(30);
        namaz.Ctr.Should().BeApproximately(0.075, 1e-9);
        namaz.Position.Should().BeApproximately(5.0, 1e-9, "(100·2 + 300·6) / 400");
        yandex.TopQueries[2].Position.Should().BeNull();

        yandex.TopPages.Select(p => (p.Path, p.ArticleId, p.Title)).Should().Equal(
            ("/", null, null),
            ("/namaz-" + _key, articleId, "Намаз " + _key),
            ("/gone", articleId + 100_000, null));
    }

    [Fact]
    public async Task GetArticleAsync_SumsTheArticlesPagesPerEngineOverEveryPathItHad()
    {
        const int articleId = 4242;
        await using (var context = CreateContext())
        {
            context.SearchVisibilityRows.AddRange(
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Page, "/new-slug", 60, 6, 2.0, articleId),
                Row(Today.AddDays(-3), SearchVisibilityRowKind.Page, "/old-slug", 40, 2, 7.0, articleId),
                Row(Today.AddDays(-10), SearchVisibilityRowKind.Page, "/old-slug", 10, 1, 9.0, articleId),
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Page, "/other", 999, 99, 1.0, articleId + 1),
                Row(Today.AddDays(-1), SearchVisibilityRowKind.Page, "/google", 5, 0, null, articleId, SearchEngine.Google));
            await context.SaveChangesAsync();
        }

        await using var reading = CreateContext();
        var result = await new SearchVisibilityService(new SearchVisibilityRepository(reading), new AnalyticsSummaryRepository(reading), [])
            .GetArticleAsync(articleId, AnalyticsPeriod.Last(7, Today));

        result.ArticleId.Should().Be(articleId);
        var yandex = result.Engines[0];
        yandex.Engine.Should().Be(SearchEngine.Yandex);
        yandex.Connected.Should().BeFalse();
        yandex.Totals.Impressions.Should().Be(100);
        yandex.Totals.Clicks.Should().Be(8);
        yandex.Totals.Position.Should().BeApproximately(4.0, 1e-9, "(60·2 + 40·7) / 100");
        yandex.Previous.Totals.Should().Be(new SearchVisibilityTotalsDto(10, 1, 0.1, 9.0));
        result.Engines[1].Totals.Should().Be(new SearchVisibilityTotalsDto(5, 0, 0, null));
    }

    private async Task<SearchVisibilityDto> GetAsync(int days, params ISearchVisibilityProvider[] providers)
    {
        await using var context = CreateContext();
        return await new SearchVisibilityService(new SearchVisibilityRepository(context), new AnalyticsSummaryRepository(context), providers)
            .GetAsync(AnalyticsPeriod.Last(days, Today));
    }

    private static SearchVisibilityDay Day(SearchEngine engine, DateOnly day, long impressions, long clicks, double? position)
        => new() { Engine = engine, Day = day, Impressions = impressions, Clicks = clicks, Position = position, ImportedAtUtc = Now };

    private static SearchVisibilityRow Row(
        DateOnly day, SearchVisibilityRowKind kind, string text, int impressions, int clicks, double? position, int? articleId = null, SearchEngine engine = SearchEngine.Yandex)
        => new() { Engine = engine, Day = day, Kind = kind, Text = text, Impressions = impressions, Clicks = clicks, Position = position, ArticleId = articleId };
}

/// <summary>The scenarios on the InMemory provider (a fresh database per test).</summary>
public sealed class SearchVisibilityTests : SearchVisibilityScenarios
{
    private readonly string _databaseName = Guid.NewGuid().ToString();

    protected override MktbaDbContext CreateContext()
        => new(new DbContextOptionsBuilder<MktbaDbContext>().UseInMemoryDatabase(_databaseName).Options);
}

/// <summary>The scenarios on PostgreSQL (<see cref="PostgresDatabaseFixture"/>).</summary>
public sealed class SearchVisibilityPostgresTests : SearchVisibilityScenarios, IClassFixture<PostgresDatabaseFixture>
{
    private readonly PostgresDatabaseFixture _database;

    public SearchVisibilityPostgresTests(PostgresDatabaseFixture database)
    {
        _database = database;
    }

    protected override MktbaDbContext CreateContext() => _database.CreateContext();
}
