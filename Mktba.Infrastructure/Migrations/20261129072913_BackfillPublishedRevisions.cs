using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <summary>
    /// A-04b (#253): readers are served a Published article's published revision, and an edit saved
    /// after it waits for review. Until now every save of a Published article went live at once, so
    /// what readers see is its latest revision: record that one as published, else every such
    /// article would show up in the moderation queue with edits readers already have.
    /// </summary>
    public partial class BackfillPublishedRevisions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE "Articles" AS a
                SET "PublishedRevisionId" = latest."Id"
                FROM (
                    SELECT DISTINCT ON ("ArticleId") "ArticleId", "Id"
                    FROM "ArticleRevisions"
                    ORDER BY "ArticleId", "Number" DESC
                ) AS latest
                WHERE latest."ArticleId" = a."Id"
                  AND a."Status" = 'Published'
                  AND a."PublishedRevisionId" IS DISTINCT FROM latest."Id";
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Data only: the earlier published revisions are not kept, and the old code ignores the column for reads.
        }
    }
}
