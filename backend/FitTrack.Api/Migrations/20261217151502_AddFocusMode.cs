using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FitTrack.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddFocusMode : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CurrentEntry",
                table: "workout_sessions",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<bool>(
                name: "InProgress",
                table: "workout_sessions",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "Dropset",
                table: "session_entries",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "SupersetGroup",
                table: "session_entries",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "plan",
                table: "session_entries",
                type: "jsonb",
                nullable: false,
                defaultValue: "{}");

            migrationBuilder.AddColumn<string>(
                name: "sets",
                table: "session_entries",
                type: "jsonb",
                nullable: false,
                defaultValue: "[]");

            migrationBuilder.CreateIndex(
                name: "IX_workout_sessions_UserId_in_progress",
                table: "workout_sessions",
                column: "UserId",
                unique: true,
                filter: "\"InProgress\"");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_workout_sessions_UserId_in_progress",
                table: "workout_sessions");

            migrationBuilder.DropColumn(
                name: "CurrentEntry",
                table: "workout_sessions");

            migrationBuilder.DropColumn(
                name: "InProgress",
                table: "workout_sessions");

            migrationBuilder.DropColumn(
                name: "Dropset",
                table: "session_entries");

            migrationBuilder.DropColumn(
                name: "SupersetGroup",
                table: "session_entries");

            migrationBuilder.DropColumn(
                name: "plan",
                table: "session_entries");

            migrationBuilder.DropColumn(
                name: "sets",
                table: "session_entries");
        }
    }
}
