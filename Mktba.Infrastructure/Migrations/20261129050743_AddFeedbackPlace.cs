using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddFeedbackPlace : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "OpinionId",
                table: "FeedbackMessages",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "ParagraphId",
                table: "FeedbackMessages",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Quote",
                table: "FeedbackMessages",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_FeedbackMessages_OpinionId",
                table: "FeedbackMessages",
                column: "OpinionId");

            migrationBuilder.CreateIndex(
                name: "IX_FeedbackMessages_ParagraphId",
                table: "FeedbackMessages",
                column: "ParagraphId");

            migrationBuilder.AddForeignKey(
                name: "FK_FeedbackMessages_Opinions_OpinionId",
                table: "FeedbackMessages",
                column: "OpinionId",
                principalTable: "Opinions",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_FeedbackMessages_Paragraphs_ParagraphId",
                table: "FeedbackMessages",
                column: "ParagraphId",
                principalTable: "Paragraphs",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_FeedbackMessages_Opinions_OpinionId",
                table: "FeedbackMessages");

            migrationBuilder.DropForeignKey(
                name: "FK_FeedbackMessages_Paragraphs_ParagraphId",
                table: "FeedbackMessages");

            migrationBuilder.DropIndex(
                name: "IX_FeedbackMessages_OpinionId",
                table: "FeedbackMessages");

            migrationBuilder.DropIndex(
                name: "IX_FeedbackMessages_ParagraphId",
                table: "FeedbackMessages");

            migrationBuilder.DropColumn(
                name: "OpinionId",
                table: "FeedbackMessages");

            migrationBuilder.DropColumn(
                name: "ParagraphId",
                table: "FeedbackMessages");

            migrationBuilder.DropColumn(
                name: "Quote",
                table: "FeedbackMessages");
        }
    }
}
