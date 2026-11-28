using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddCommentParagraph : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ParagraphExcerpt",
                table: "ArticleComments",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "ParagraphId",
                table: "ArticleComments",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_ArticleComments_ParagraphId",
                table: "ArticleComments",
                column: "ParagraphId");

            migrationBuilder.AddForeignKey(
                name: "FK_ArticleComments_Paragraphs_ParagraphId",
                table: "ArticleComments",
                column: "ParagraphId",
                principalTable: "Paragraphs",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_ArticleComments_Paragraphs_ParagraphId",
                table: "ArticleComments");

            migrationBuilder.DropIndex(
                name: "IX_ArticleComments_ParagraphId",
                table: "ArticleComments");

            migrationBuilder.DropColumn(
                name: "ParagraphExcerpt",
                table: "ArticleComments");

            migrationBuilder.DropColumn(
                name: "ParagraphId",
                table: "ArticleComments");
        }
    }
}
