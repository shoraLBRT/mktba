using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Mktba.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddSiteSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "SiteSettings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    SiteName = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: true),
                    DescriptionRu = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: true),
                    DescriptionEn = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: true),
                    MetrikaCounterId = table.Column<long>(type: "bigint", nullable: true),
                    YandexVerification = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: true),
                    GoogleVerification = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: true),
                    CloseFromIndexing = table.Column<bool>(type: "boolean", nullable: false),
                    RobotsDisallow = table.Column<string>(type: "character varying(4096)", maxLength: 4096, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SiteSettings", x => x.Id);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "SiteSettings");
        }
    }
}
