using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services.SearchVisibility;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;
using Mktba.Infrastructure.Repositories;

namespace Mktba.Application.Tests;

/// <summary>
/// N-10 (#152): the daily import of search visibility from fake engines. The same scenarios run on
/// the InMemory provider and on PostgreSQL (set-based deletes, the transaction of a day).
/// </summary>
public abstract class SearchVisibilityImportScenarios : IAsyncLifetime
{
    private static readonly DateOnly Today = new(2026, 11, 20);
    private static readonly DateTime Now = Today.ToDateTime(new TimeOnly(4, 0), DateTimeKind.Utc);

    private readonly string _key = Guid.NewGuid().ToString("N")[..8];

    protected abstract MktbaDbContext CreateContext();

    public async Task InitializeAsync()
    {
        // The PostgreSQL database is shared by the tests of the class.
        await using var context = CreateContext();
        context.SearchVisibilityRows.RemoveRange(await context.SearchVisibilityRows.ToListAsync());
        context.SearchVisibilityDays.RemoveRange(await context.SearchVisibilityDays.ToListAsync());
        await context.SaveChangesAsync();
    }

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task RunAsync_GivenAConnectedEngine_ImportsEveryDayOfTheBackfillEndingLagDaysAgoOldestFirst()
    {
        var engine = Engine(SearchEngine.Yandex);

        var run = await RunAsync(Options(backfill: 4, lag: 2), engine);

        engine.Fetched.Should().Equal(Today.AddDays(-5), Today.AddDays(-4), Today.AddDays(-3), Today.AddDays(-2));
        run.DaysImported.Should().Be(4);
        run.FailedEngines.Should().BeEmpty();
        await using var context = CreateContext();
        var days = await context.SearchVisibilityDays.AsNoTracking().OrderBy(d => d.Day).ToListAsync();
        days.Select(d => d.Day).Should().Equal(engine.Fetched);
        days.Should().AllSatisfy(d =>
        {
            d.Engine.Should().Be(SearchEngine.Yandex);
            d.Impressions.Should().Be(1000);
            d.Clicks.Should().Be(50);
            d.Position.Should().Be(7.5);
            d.ImportedAtUtc.Should().Be(Now);
        });
    }

    [Fact]
    public async Task RunAsync_GivenQueriesAndPages_StoresQueriesInLowerCaseAndPagesAsPathsMatchedToTheirArticles()
    {
        var (current, renamed, english) = await SeedArticlesAsync();
        var engine = Engine(SearchEngine.Google, _ => Day(
            queries:
            [
                new SearchVisibilityStat("Намаз В Пути", 30, 3, 2.0),
                new SearchVisibilityStat("намаз в пути", 10, 1, 6.0),
                new SearchVisibilityStat("  ", 5, 0, 1.0),
            ],
            pages:
            [
                new SearchVisibilityStat($"https://mktba.ru/namaz-{_key}", 40, 4, 3.0),
                new SearchVisibilityStat($"https://mktba.ru/%D0%B7%D0%B0%D0%BA%D1%8F%D1%82-{_key}/?utm=x#top", 20, 2, 5.0),
                new SearchVisibilityStat($"https://mktba.ru/en/prayer-{_key}", 8, 1, null),
                new SearchVisibilityStat("https://mktba.ru/", 100, 9, 1.5),
                new SearchVisibilityStat("/search", 3, 0, 9.0),
            ]));

        await RunAsync(Options(backfill: 1, lag: 0), engine);

        await using var context = CreateContext();
        var rows = await context.SearchVisibilityRows.AsNoTracking().ToListAsync();
        var query = rows.Should().ContainSingle(r => r.Kind == SearchVisibilityRowKind.Query).Subject;
        query.Text.Should().Be("намаз в пути");
        query.Impressions.Should().Be(40);
        query.Clicks.Should().Be(4);
        query.Position.Should().Be(3.0, "the positions are weighted by impressions: (30·2 + 10·6) / 40");

        var pages = rows.Where(r => r.Kind == SearchVisibilityRowKind.Page).ToDictionary(r => r.Text);
        pages.Keys.Should().BeEquivalentTo([$"/namaz-{_key}", $"/закят-{_key}", $"/en/prayer-{_key}", "/", "/search"]);
        pages[$"/namaz-{_key}"].ArticleId.Should().Be(current);
        pages[$"/закят-{_key}"].ArticleId.Should().Be(renamed, "an old slug still leads to its article");
        pages[$"/en/prayer-{_key}"].ArticleId.Should().Be(english);
        pages[$"/en/prayer-{_key}"].Position.Should().BeNull();
        pages["/"].ArticleId.Should().BeNull();
        pages["/search"].ArticleId.Should().BeNull();
    }

    [Fact]
    public async Task RunAsync_RunAgain_FetchesOnlyTheRefreshDaysAndReplacesThem()
    {
        var calls = 0;
        var engine = Engine(SearchEngine.Yandex, _ =>
        {
            calls++;
            return Day(totals: new SearchVisibilityStat(string.Empty, calls, 0, null), queries: [new SearchVisibilityStat("q" + calls, 1, 0, null)]);
        });
        var options = Options(backfill: 6, lag: 1, refresh: 2);
        await RunAsync(options, engine);
        engine.Fetched.Clear();

        var run = await RunAsync(options, engine);

        engine.Fetched.Should().Equal(Today.AddDays(-2), Today.AddDays(-1));
        run.DaysImported.Should().Be(2);
        await using var context = CreateContext();
        (await context.SearchVisibilityDays.CountAsync()).Should().Be(6);
        var newest = await context.SearchVisibilityRows.AsNoTracking().Where(r => r.Day == Today.AddDays(-1)).ToListAsync();
        newest.Should().ContainSingle().Which.Text.Should().Be("q8", "the day is replaced, not added to");
    }

    [Fact]
    public async Task RunAsync_GivenAnEngineThatFails_StopsItAndImportsTheOthers()
    {
        var failing = Engine(SearchEngine.Yandex, day => day == Today.AddDays(-1)
            ? throw new SearchVisibilityProviderException("Yandex Webmaster answered 401 to the history request.")
            : Day());
        var working = Engine(SearchEngine.Google);
        var unconfigured = new UnconfiguredProvider();

        var run = await RunAsync(Options(backfill: 3, lag: 0), failing, working, unconfigured);

        run.FailedEngines.Should().Equal(SearchEngine.Yandex);
        failing.Fetched.Should().Equal(Today.AddDays(-2), Today.AddDays(-1));
        working.Fetched.Should().HaveCount(3);
        unconfigured.Fetched.Should().BeFalse();
        await using var context = CreateContext();
        (await context.SearchVisibilityDays.CountAsync(d => d.Engine == SearchEngine.Yandex)).Should().Be(1);
        (await context.SearchVisibilityDays.CountAsync(d => d.Engine == SearchEngine.Google)).Should().Be(3);
    }

    [Fact]
    public async Task RunAsync_GivenDaysPastTheRetention_RemovesThemWithTheirRows()
    {
        await using (var context = CreateContext())
        {
            context.SearchVisibilityDays.AddRange(
                new SearchVisibilityDay { Engine = SearchEngine.Yandex, Day = Today.AddDays(-31), ImportedAtUtc = Now },
                new SearchVisibilityDay { Engine = SearchEngine.Yandex, Day = Today.AddDays(-30), ImportedAtUtc = Now });
            context.SearchVisibilityRows.AddRange(
                new SearchVisibilityRow { Engine = SearchEngine.Yandex, Day = Today.AddDays(-31), Kind = SearchVisibilityRowKind.Query, Text = "old" },
                new SearchVisibilityRow { Engine = SearchEngine.Yandex, Day = Today.AddDays(-30), Kind = SearchVisibilityRowKind.Query, Text = "kept" });
            await context.SaveChangesAsync();
        }

        var run = await RunAsync(Options(backfill: 1, lag: 0, retention: 30));

        run.DaysRemoved.Should().Be(1);
        await using var check = CreateContext();
        (await check.SearchVisibilityDays.Select(d => d.Day).ToListAsync()).Should().Equal(Today.AddDays(-30));
        (await check.SearchVisibilityRows.Select(r => r.Text).ToListAsync()).Should().Equal("kept");
    }

    private async Task<(int Current, int Renamed, int English)> SeedArticlesAsync()
    {
        await using var context = CreateContext();
        var current = new Article { Title = "Намаз " + _key, Slug = "namaz-" + _key, Status = ArticleStatus.Published };
        var renamed = new Article { Title = "Закят " + _key, Slug = "zakyat-" + _key, Status = ArticleStatus.Published };
        renamed.SlugRedirects.Add(new ArticleSlugRedirect { Slug = "закят-" + _key });
        var english = new Article { Title = "Prayer " + _key, Slug = "prayer-" + _key, Locale = "en", Status = ArticleStatus.Published };
        context.Articles.AddRange(current, renamed, english);
        await context.SaveChangesAsync();
        return (current.Id, renamed.Id, english.Id);
    }

    private async Task<SearchVisibilityImportRun> RunAsync(SearchVisibilityOptions options, params ISearchVisibilityProvider[] providers)
    {
        await using var context = CreateContext();
        return await new SearchVisibilityImportService(
                providers,
                new SearchVisibilityRepository(context),
                new FeedbackTests.FakeClock(Now),
                Microsoft.Extensions.Options.Options.Create(options),
                NullLogger<SearchVisibilityImportService>.Instance)
            .RunAsync();
    }

    private static SearchVisibilityOptions Options(int backfill, int lag, int refresh = 1, int retention = 480)
        => new() { BackfillDays = backfill, LagDays = lag, RefreshDays = refresh, RetentionDays = retention };

    private static FakeSearchVisibilityProvider Engine(SearchEngine engine, Func<DateOnly, SearchVisibilityDayData>? days = null)
        => new(engine, days ?? (_ => Day()), isDemo: false);

    private static SearchVisibilityDayData Day(
        SearchVisibilityStat? totals = null, IReadOnlyList<SearchVisibilityStat>? queries = null, IReadOnlyList<SearchVisibilityStat>? pages = null)
        => new(totals ?? new SearchVisibilityStat(string.Empty, 1000, 50, 7.5), queries ?? [], pages ?? []);

    private sealed class UnconfiguredProvider : ISearchVisibilityProvider
    {
        public bool Fetched { get; private set; }

        public SearchEngine Engine => SearchEngine.Google;

        public bool IsConfigured => false;

        public bool IsDemo => false;

        public Task<SearchVisibilityDayData> FetchDayAsync(DateOnly day, int maxRows, CancellationToken cancellationToken)
        {
            Fetched = true;
            throw new InvalidOperationException("An engine without credentials is never asked.");
        }
    }
}

/// <summary>The scenarios on the InMemory provider (a fresh database per test).</summary>
public sealed class SearchVisibilityImportTests : SearchVisibilityImportScenarios
{
    private readonly string _databaseName = Guid.NewGuid().ToString();

    protected override MktbaDbContext CreateContext()
        => new(new DbContextOptionsBuilder<MktbaDbContext>().UseInMemoryDatabase(_databaseName).Options);

    [Theory]
    [InlineData("https://mktba.ru/namaz", "/namaz")]
    [InlineData("https://mktba.ru/namaz/", "/namaz")]
    [InlineData("https://mktba.ru/", "/")]
    [InlineData("https://mktba.ru", "/")]
    [InlineData("https://mktba.ru/en/prayer?x=1#y", "/en/prayer")]
    [InlineData("https://mktba.ru/%D0%BD%D0%B0%D0%BC%D0%B0%D0%B7", "/намаз")]
    [InlineData("/search?q=a", "/search")]
    [InlineData("namaz", "/namaz")]
    public void PathOf_GivenAPageAsAnEngineNamesIt_ReturnsTheDecodedSitePath(string page, string expected)
    {
        SearchVisibilityImportService.PathOf(page).Should().Be(expected);
    }
}

/// <summary>The scenarios on PostgreSQL (<see cref="PostgresDatabaseFixture"/>).</summary>
public sealed class SearchVisibilityImportPostgresTests : SearchVisibilityImportScenarios, IClassFixture<PostgresDatabaseFixture>
{
    private readonly PostgresDatabaseFixture _database;

    public SearchVisibilityImportPostgresTests(PostgresDatabaseFixture database)
    {
        _database = database;
    }

    protected override MktbaDbContext CreateContext() => _database.CreateContext();
}
