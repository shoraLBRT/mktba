using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddSearchVisibility : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "SearchVisibilityDays",
                columns: table => new
                {
                    Engine = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Day = table.Column<DateOnly>(type: "date", nullable: false),
                    Impressions = table.Column<long>(type: "bigint", nullable: false),
                    Clicks = table.Column<long>(type: "bigint", nullable: false),
                    Position = table.Column<double>(type: "double precision", nullable: true),
                    ImportedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SearchVisibilityDays", x => new { x.Engine, x.Day });
                });

            migrationBuilder.CreateTable(
                name: "SearchVisibilityRows",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Engine = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Day = table.Column<DateOnly>(type: "date", nullable: false),
                    Kind = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Text = table.Column<string>(type: "character varying(512)", maxLength: 512, nullable: false),
                    ArticleId = table.Column<int>(type: "integer", nullable: true),
                    Impressions = table.Column<int>(type: "integer", nullable: false),
                    Clicks = table.Column<int>(type: "integer", nullable: false),
                    Position = table.Column<double>(type: "double precision", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SearchVisibilityRows", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_SearchVisibilityDays_Day",
                table: "SearchVisibilityDays",
                column: "Day");

            migrationBuilder.CreateIndex(
                name: "IX_SearchVisibilityRows_ArticleId_Day",
                table: "SearchVisibilityRows",
                columns: new[] { "ArticleId", "Day" });

            migrationBuilder.CreateIndex(
                name: "IX_SearchVisibilityRows_Day",
                table: "SearchVisibilityRows",
                column: "Day");

            migrationBuilder.CreateIndex(
                name: "IX_SearchVisibilityRows_Engine_Day_Kind",
                table: "SearchVisibilityRows",
                columns: new[] { "Engine", "Day", "Kind" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "SearchVisibilityDays");

            migrationBuilder.DropTable(
                name: "SearchVisibilityRows");
        }
    }
}
