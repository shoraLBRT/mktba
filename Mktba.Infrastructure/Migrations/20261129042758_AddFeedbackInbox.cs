using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddFeedbackInbox : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "IssueCheckedAtUtc",
                table: "FeedbackMessages",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "IssueLabels",
                table: "FeedbackMessages",
                type: "character varying(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "IssueState",
                table: "FeedbackMessages",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "FeedbackReplies",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    FeedbackMessageId = table.Column<int>(type: "integer", nullable: false),
                    AuthorId = table.Column<int>(type: "integer", nullable: true),
                    Text = table.Column<string>(type: "character varying(4000)", maxLength: 4000, nullable: false),
                    CreatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    State = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Attempts = table.Column<int>(type: "integer", nullable: false),
                    NextAttemptAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    LastAttemptAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    SentAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    LastError = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_FeedbackReplies", x => x.Id);
                    table.ForeignKey(
                        name: "FK_FeedbackReplies_FeedbackMessages_FeedbackMessageId",
                        column: x => x.FeedbackMessageId,
                        principalTable: "FeedbackMessages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_FeedbackReplies_Users_AuthorId",
                        column: x => x.AuthorId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateIndex(
                name: "IX_FeedbackMessages_CreatedAtUtc",
                table: "FeedbackMessages",
                column: "CreatedAtUtc");

            migrationBuilder.CreateIndex(
                name: "IX_FeedbackMessages_DeliveryState_IssueCheckedAtUtc",
                table: "FeedbackMessages",
                columns: new[] { "DeliveryState", "IssueCheckedAtUtc" });

            migrationBuilder.CreateIndex(
                name: "IX_FeedbackReplies_AuthorId",
                table: "FeedbackReplies",
                column: "AuthorId");

            migrationBuilder.CreateIndex(
                name: "IX_FeedbackReplies_FeedbackMessageId",
                table: "FeedbackReplies",
                column: "FeedbackMessageId");

            migrationBuilder.CreateIndex(
                name: "IX_FeedbackReplies_State_NextAttemptAt",
                table: "FeedbackReplies",
                columns: new[] { "State", "NextAttemptAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "FeedbackReplies");

            migrationBuilder.DropIndex(
                name: "IX_FeedbackMessages_CreatedAtUtc",
                table: "FeedbackMessages");

            migrationBuilder.DropIndex(
                name: "IX_FeedbackMessages_DeliveryState_IssueCheckedAtUtc",
                table: "FeedbackMessages");

            migrationBuilder.DropColumn(
                name: "IssueCheckedAtUtc",
                table: "FeedbackMessages");

            migrationBuilder.DropColumn(
                name: "IssueLabels",
                table: "FeedbackMessages");

            migrationBuilder.DropColumn(
                name: "IssueState",
                table: "FeedbackMessages");
        }
    }
}
