using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <summary>
    /// N-12 (#154): the privacy policy page takes the first URL segment <c>privacy</c>. An article
    /// already there moves to the first free <c>privacy-2</c>, <c>privacy-3</c>, … of its locale and
    /// keeps the old slug as its redirect, as in <c>MoveArticlesOffReservedSlugs</c>. The word is
    /// spelled out here on purpose. No schema change.
    /// </summary>
    public partial class MoveArticlesOffPrivacySlug : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                DECLARE
                    reserved_article RECORD;
                    candidate TEXT;
                    suffix INT;
                BEGIN
                    FOR reserved_article IN
                        SELECT "Id", "Locale", "Slug" FROM "Articles"
                        WHERE "Slug" = 'privacy'
                        ORDER BY "Id"
                    LOOP
                        suffix := 2;
                        LOOP
                            candidate := reserved_article."Slug" || '-' || suffix;
                            EXIT WHEN NOT EXISTS (
                                    SELECT 1 FROM "Articles" WHERE "Locale" = reserved_article."Locale" AND "Slug" = candidate)
                                AND NOT EXISTS (
                                    SELECT 1 FROM "ArticleSlugRedirects" WHERE "Locale" = reserved_article."Locale" AND "Slug" = candidate);
                            suffix := suffix + 1;
                        END LOOP;

                        UPDATE "Articles" SET "Slug" = candidate WHERE "Id" = reserved_article."Id";

                        IF NOT EXISTS (
                            SELECT 1 FROM "ArticleSlugRedirects"
                            WHERE "Locale" = reserved_article."Locale" AND "Slug" = reserved_article."Slug")
                        THEN
                            INSERT INTO "ArticleSlugRedirects" ("Slug", "Locale", "ArticleId")
                            VALUES (reserved_article."Slug", reserved_article."Locale", reserved_article."Id");
                        END IF;
                    END LOOP;
                END $$;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Moved articles keep their new slug: the old one is still a redirect to them.
        }
    }
}
