using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FitTrack.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddAppearance : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Accent",
                table: "users",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "Default");

            migrationBuilder.AddColumn<string>(
                name: "Background",
                table: "users",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "Decorated");

            migrationBuilder.AddColumn<string>(
                name: "Corners",
                table: "users",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "Rounded");

            migrationBuilder.AddColumn<bool>(
                name: "ReduceMotion",
                table: "users",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "TextSize",
                table: "users",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "Medium");

            migrationBuilder.AddColumn<string>(
                name: "Theme",
                table: "users",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "System");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Accent",
                table: "users");

            migrationBuilder.DropColumn(
                name: "Background",
                table: "users");

            migrationBuilder.DropColumn(
                name: "Corners",
                table: "users");

            migrationBuilder.DropColumn(
                name: "ReduceMotion",
                table: "users");

            migrationBuilder.DropColumn(
                name: "TextSize",
                table: "users");

            migrationBuilder.DropColumn(
                name: "Theme",
                table: "users");
        }
    }
}
