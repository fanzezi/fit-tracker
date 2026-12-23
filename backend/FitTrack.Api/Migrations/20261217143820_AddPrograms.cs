using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FitTrack.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddPrograms : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "EnrollmentId",
                table: "workout_sessions",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ProgramDayId",
                table: "workout_sessions",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "programs",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: true),
                    BuiltInKey = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_programs", x => x.Id);
                    table.ForeignKey(
                        name: "FK_programs_users_OwnerId",
                        column: x => x.OwnerId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "program_days",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ProgramId = table.Column<Guid>(type: "uuid", nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false),
                    DayNumber = table.Column<int>(type: "integer", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_program_days", x => x.Id);
                    table.ForeignKey(
                        name: "FK_program_days_programs_ProgramId",
                        column: x => x.ProgramId,
                        principalTable: "programs",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "program_enrollments",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProgramId = table.Column<Guid>(type: "uuid", nullable: false),
                    StartedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_program_enrollments", x => x.Id);
                    table.ForeignKey(
                        name: "FK_program_enrollments_programs_ProgramId",
                        column: x => x.ProgramId,
                        principalTable: "programs",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_program_enrollments_users_UserId",
                        column: x => x.UserId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "program_items",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    DayId = table.Column<Guid>(type: "uuid", nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Sets = table.Column<int>(type: "integer", nullable: true),
                    Reps = table.Column<int>(type: "integer", nullable: true),
                    DurationMinutes = table.Column<decimal>(type: "numeric(6,1)", precision: 6, scale: 1, nullable: true),
                    Dropset = table.Column<bool>(type: "boolean", nullable: false),
                    SupersetGroup = table.Column<int>(type: "integer", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_program_items", x => x.Id);
                    table.ForeignKey(
                        name: "FK_program_items_program_days_DayId",
                        column: x => x.DayId,
                        principalTable: "program_days",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_workout_sessions_EnrollmentId",
                table: "workout_sessions",
                column: "EnrollmentId");

            migrationBuilder.CreateIndex(
                name: "IX_workout_sessions_ProgramDayId",
                table: "workout_sessions",
                column: "ProgramDayId");

            migrationBuilder.CreateIndex(
                name: "IX_program_days_ProgramId_Position",
                table: "program_days",
                columns: new[] { "ProgramId", "Position" });

            migrationBuilder.CreateIndex(
                name: "IX_program_enrollments_ProgramId",
                table: "program_enrollments",
                column: "ProgramId");

            migrationBuilder.CreateIndex(
                name: "IX_program_enrollments_UserId",
                table: "program_enrollments",
                column: "UserId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_program_items_DayId_Position",
                table: "program_items",
                columns: new[] { "DayId", "Position" });

            migrationBuilder.CreateIndex(
                name: "IX_programs_BuiltInKey",
                table: "programs",
                column: "BuiltInKey",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_programs_OwnerId",
                table: "programs",
                column: "OwnerId");

            migrationBuilder.AddForeignKey(
                name: "FK_workout_sessions_program_days_ProgramDayId",
                table: "workout_sessions",
                column: "ProgramDayId",
                principalTable: "program_days",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_workout_sessions_program_enrollments_EnrollmentId",
                table: "workout_sessions",
                column: "EnrollmentId",
                principalTable: "program_enrollments",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_workout_sessions_program_days_ProgramDayId",
                table: "workout_sessions");

            migrationBuilder.DropForeignKey(
                name: "FK_workout_sessions_program_enrollments_EnrollmentId",
                table: "workout_sessions");

            migrationBuilder.DropTable(
                name: "program_enrollments");

            migrationBuilder.DropTable(
                name: "program_items");

            migrationBuilder.DropTable(
                name: "program_days");

            migrationBuilder.DropTable(
                name: "programs");

            migrationBuilder.DropIndex(
                name: "IX_workout_sessions_EnrollmentId",
                table: "workout_sessions");

            migrationBuilder.DropIndex(
                name: "IX_workout_sessions_ProgramDayId",
                table: "workout_sessions");

            migrationBuilder.DropColumn(
                name: "EnrollmentId",
                table: "workout_sessions");

            migrationBuilder.DropColumn(
                name: "ProgramDayId",
                table: "workout_sessions");
        }
    }
}
