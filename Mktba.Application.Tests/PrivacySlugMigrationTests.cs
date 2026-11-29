using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Mktba.Domain.Entities;

namespace Mktba.Application.Tests;

/// <summary>
/// N-12 (#154): migration <c>MoveArticlesOffPrivacySlug</c> moves articles off the new reserved slug
/// <c>privacy</c> to the first free <c>privacy-N</c> of their locale, keeping the old slug as a
/// redirect. Runs on a real PostgreSQL (<see cref="PostgresDatabaseFixture"/>): rolled back, rows
/// saved, applied again.
/// </summary>
public class PrivacySlugMigrationTests : IClassFixture<PostgresDatabaseFixture>
{
    private readonly PostgresDatabaseFixture _database;

    public PrivacySlugMigrationTests(PostgresDatabaseFixture database)
    {
        _database = database;
    }

    [Fact]
    public async Task GivenArticlesAtPrivacy_WhenMigrationRuns_ThenTheyMoveToTheFirstFreeSlugWithARedirect()
    {
        Article russian, taken, english, ordinary;
        await using (var context = _database.CreateContext())
        {
            var migrations = context.Database.GetMigrations().ToList();
            var before = migrations[migrations.FindIndex(id => id.EndsWith("_MoveArticlesOffPrivacySlug", StringComparison.Ordinal)) - 1];
            var migrator = context.GetService<IMigrator>();
            await migrator.MigrateAsync(before);

            russian = Article("Конфиденциальность", "privacy");
            taken = Article("Другая", "privacy-2");
            english = Article("Privacy", "privacy", "en");
            ordinary = Article("Намаз", "namaz");
            // Written through a model without the columns later migrations add (the link index, O-11).
            await using (var writing = _database.CreatePreTrashContext())
            {
                writing.AddRange(russian, taken, english, ordinary);
                await writing.SaveChangesAsync();
            }

            await migrator.MigrateAsync();
        }

        await using var check = _database.CreateContext();
        var slugs = await check.Articles.AsNoTracking().ToDictionaryAsync(article => article.Id, article => article.Slug);
        slugs[russian.Id].Should().Be("privacy-3");
        slugs[taken.Id].Should().Be("privacy-2");
        slugs[english.Id].Should().Be("privacy-2");
        slugs[ordinary.Id].Should().Be("namaz");

        var redirects = await check.ArticleSlugRedirects.AsNoTracking()
            .Select(redirect => new { redirect.ArticleId, redirect.Locale, redirect.Slug })
            .ToListAsync();
        redirects.Should().BeEquivalentTo([
            new { ArticleId = russian.Id, Locale = "ru", Slug = "privacy" },
            new { ArticleId = english.Id, Locale = "en", Slug = "privacy" },
        ]);
    }

    private static Article Article(string title, string slug, string locale = "ru")
        => new() { Title = title, Slug = slug, Locale = locale, Status = ArticleStatus.Published };
}
