using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddCommentSubscriptions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "EmailComments",
                table: "UserNotificationSettings",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "PublishedAt",
                table: "ArticleComments",
                type: "timestamp with time zone",
                nullable: true);

            // C-05 (#131): comments readers have seen count as published when they were written, so
            // approving one again later notifies nobody; only those still held were never published.
            migrationBuilder.Sql("""
                UPDATE "ArticleComments" SET "PublishedAt" = "CreatedAt" WHERE "Status" <> 'Pending';
                """);

            migrationBuilder.CreateTable(
                name: "ArticleCommentSubscriptions",
                columns: table => new
                {
                    ArticleId = table.Column<int>(type: "integer", nullable: false),
                    UserId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ArticleCommentSubscriptions", x => new { x.ArticleId, x.UserId });
                    table.ForeignKey(
                        name: "FK_ArticleCommentSubscriptions_Articles_ArticleId",
                        column: x => x.ArticleId,
                        principalTable: "Articles",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_ArticleCommentSubscriptions_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ArticleCommentSubscriptions_UserId",
                table: "ArticleCommentSubscriptions",
                column: "UserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ArticleCommentSubscriptions");

            migrationBuilder.DropColumn(
                name: "EmailComments",
                table: "UserNotificationSettings");

            migrationBuilder.DropColumn(
                name: "PublishedAt",
                table: "ArticleComments");
        }
    }
}
