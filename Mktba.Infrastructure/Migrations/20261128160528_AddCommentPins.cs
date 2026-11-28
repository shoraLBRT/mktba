using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddCommentPins : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "PinnedAt",
                table: "ArticleComments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "PinnedById",
                table: "ArticleComments",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_ArticleComments_PinnedById",
                table: "ArticleComments",
                column: "PinnedById");

            migrationBuilder.AddForeignKey(
                name: "FK_ArticleComments_Users_PinnedById",
                table: "ArticleComments",
                column: "PinnedById",
                principalTable: "Users",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_ArticleComments_Users_PinnedById",
                table: "ArticleComments");

            migrationBuilder.DropIndex(
                name: "IX_ArticleComments_PinnedById",
                table: "ArticleComments");

            migrationBuilder.DropColumn(
                name: "PinnedAt",
                table: "ArticleComments");

            migrationBuilder.DropColumn(
                name: "PinnedById",
                table: "ArticleComments");
        }
    }
}
