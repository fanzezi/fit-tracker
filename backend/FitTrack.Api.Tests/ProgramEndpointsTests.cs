using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Programs;
using FitTrack.Api.Routines;
using FitTrack.Api.Workouts;
using Microsoft.AspNetCore.Mvc;

namespace FitTrack.Api.Tests;

/// <summary>
/// All signed-in clients are the same test user, and tests run one after another, so each
/// test starts its own run of a program (starting again resets progress).
/// </summary>
[Collection("api")]
public class ProgramEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    private const string SmallCsv = """
        Program:,,
        Test plan,,
        Day 1 - Push,,
        Bench press,3 set,10 rep
        Day 3 - Pull,,
        Row,3 superset,10 rep
        Curl,,12 rep
        20min Cardio,,
        """;

    private async Task<(HttpClient Client, ProgramSummary BuiltIn)> SignedInWithBuiltIn()
    {
        var client = await factory.CreateSignedInClientAsync();
        var programs = await client.GetFromJsonAsync<List<ProgramSummary>>("/api/programs", Json);
        return (client, programs!.Single(p => p.BuiltIn && p.Name == "Shape & Tone"));
    }

    private static async Task<ProgramSummary> Import(HttpClient client, string csv = SmallCsv)
    {
        var response = await client.PostAsJsonAsync("/api/programs/import", new ImportProgramRequest("plan.csv", csv), Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ProgramSummary>(Json))!;
    }

    private static async Task<ActiveProgram> Start(HttpClient client, Guid programId)
    {
        var response = await client.PostAsync($"/api/programs/{programId}/start", null);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ActiveProgram>(Json))!;
    }

    private static SaveWorkoutRequest LogDay(ProgramDayDto day, DateOnly date) => new(
        date,
        null,
        day.Name,
        RoutineType.Gym,
        null,
        day.Items.Select(i => new SaveWorkoutItem(i.Name,
            i.DurationMinutes is { } min ? new TargetDto(DurationMinutes: min) : new TargetDto(Sets: i.Sets, Reps: i.Reps ?? 10))).ToList(),
        day.Id);

    [Fact]
    public async Task Requires_sign_in()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/api/programs")).StatusCode);
    }

    [Fact]
    public async Task The_built_in_program_is_listed_with_all_its_days()
    {
        var (client, builtIn) = await SignedInWithBuiltIn();

        Assert.Equal(40, builtIn.DayCount);

        var detail = await client.GetFromJsonAsync<ProgramDetail>($"/api/programs/{builtIn.Id}", Json);
        Assert.False(detail!.CanDelete);
        var day22 = detail.Days.Single(d => d.DayNumber == 22);
        Assert.Equal("Legs", day22.Name);
        Assert.Equal([null, 1, 1, 2, 2, null, null], day22.Items.Select(i => i.SupersetGroup));
        Assert.Contains(detail.Days.Single(d => d.DayNumber == 2).Items, i => i.DurationMinutes == 20);
    }

    [Fact]
    public async Task Next_in_line_moves_on_as_days_are_logged()
    {
        var (client, builtIn) = await SignedInWithBuiltIn();

        var active = await Start(client, builtIn.Id);
        Assert.Equal((0, 40), (active.CompletedDays, active.TotalDays));
        Assert.Equal(1, active.NextDay!.DayNumber);

        // Log day 1 (cardio-free), then day 2 which has "20 min cardio".
        var logged = await client.PostAsJsonAsync("/api/workouts", LogDay(active.NextDay, new DateOnly(2024, 5, 1)), Json);
        Assert.Equal(HttpStatusCode.Created, logged.StatusCode);
        active = (await client.GetFromJsonAsync<ActiveProgram>("/api/programs/active", Json))!;
        Assert.Equal(1, active.CompletedDays);
        Assert.Equal(2, active.NextDay!.DayNumber);

        Assert.Equal(HttpStatusCode.Created,
            (await client.PostAsJsonAsync("/api/workouts", LogDay(active.NextDay, new DateOnly(2024, 5, 2)), Json)).StatusCode);
        active = (await client.GetFromJsonAsync<ActiveProgram>("/api/programs/active", Json))!;
        Assert.Equal(3, active.NextDay!.DayNumber);

        // Deleting the day-1 workout puts day 1 back in line.
        var day1Workout = (await logged.Content.ReadFromJsonAsync<WorkoutDetail>(Json))!;
        await client.DeleteAsync($"/api/workouts/{day1Workout.Id}");
        active = (await client.GetFromJsonAsync<ActiveProgram>("/api/programs/active", Json))!;
        Assert.Equal(1, active.NextDay!.DayNumber);
        Assert.Equal(1, active.CompletedDays);
    }

    [Fact]
    public async Task Starting_again_resets_progress_and_stopping_ends_it()
    {
        var (client, _) = await SignedInWithBuiltIn();
        var mine = await Import(client);

        var active = await Start(client, mine.Id);
        await client.PostAsJsonAsync("/api/workouts", LogDay(active.NextDay!, new DateOnly(2024, 5, 3)), Json);
        active = (await client.GetFromJsonAsync<ActiveProgram>("/api/programs/active", Json))!;
        Assert.Equal(1, active.CompletedDays);

        active = await Start(client, mine.Id);
        Assert.Equal(0, active.CompletedDays);

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync("/api/programs/active")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/programs/active")).StatusCode);
    }

    [Fact]
    public async Task Finishing_every_day_leaves_nothing_next()
    {
        var (client, _) = await SignedInWithBuiltIn();
        var mine = await Import(client);
        var active = await Start(client, mine.Id);

        for (var i = 0; active.NextDay is not null && i < 5; i++)
        {
            await client.PostAsJsonAsync("/api/workouts", LogDay(active.NextDay, new DateOnly(2024, 5, 10 + i)), Json);
            active = (await client.GetFromJsonAsync<ActiveProgram>("/api/programs/active", Json))!;
        }

        Assert.Null(active.NextDay);
        Assert.Equal((2, 2), (active.CompletedDays, active.TotalDays));
    }

    [Fact]
    public async Task A_workout_can_only_link_a_day_of_the_program_you_follow()
    {
        var (client, builtIn) = await SignedInWithBuiltIn();
        var mine = await Import(client);
        var other = await client.GetFromJsonAsync<ProgramDetail>($"/api/programs/{builtIn.Id}", Json);
        await Start(client, mine.Id);

        var response = await client.PostAsJsonAsync("/api/workouts", LogDay(other!.Days[0], new DateOnly(2024, 5, 20)), Json);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>(Json);
        Assert.Contains("programDayId", problem!.Errors.Keys);
    }

    [Fact]
    public async Task Imported_programs_are_private_and_deletable_built_in_are_not()
    {
        var (client, builtIn) = await SignedInWithBuiltIn();
        var mine = await Import(client);

        var (strangerProgramId, _) = await factory.WithDbAsync(async db =>
        {
            var stranger = new User { DisplayName = "Stranger" };
            var program = new TrainingProgram { Name = "Theirs", Owner = stranger };
            db.Add(program);
            await db.SaveChangesAsync();
            return (program.Id, 0);
        });

        var list = await client.GetFromJsonAsync<List<ProgramSummary>>("/api/programs", Json);
        Assert.Contains(list!, p => p.Id == mine.Id && !p.BuiltIn && p.DayCount == 2 && p.ExerciseCount == 4);
        Assert.DoesNotContain(list!, p => p.Id == strangerProgramId);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/programs/{strangerProgramId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync($"/api/programs/{strangerProgramId}/start", null)).StatusCode);

        Assert.Equal(HttpStatusCode.Forbidden, (await client.DeleteAsync($"/api/programs/{builtIn.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/programs/{mine.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/programs/{mine.Id}")).StatusCode);
    }

    [Fact]
    public async Task Deleting_the_program_you_follow_keeps_the_workouts()
    {
        var (client, _) = await SignedInWithBuiltIn();
        var mine = await Import(client);
        var active = await Start(client, mine.Id);
        var logged = await client.PostAsJsonAsync("/api/workouts", LogDay(active.NextDay!, new DateOnly(2024, 5, 25)), Json);
        var workout = (await logged.Content.ReadFromJsonAsync<WorkoutDetail>(Json))!;

        await client.DeleteAsync($"/api/programs/{mine.Id}");

        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/programs/active")).StatusCode);
        var kept = await client.GetFromJsonAsync<WorkoutDetail>($"/api/workouts/{workout.Id}", Json);
        Assert.Null(kept!.ProgramDayId);
        Assert.Equal("Push", kept.Name);
    }

    [Fact]
    public async Task A_bad_file_is_refused_with_the_problems()
    {
        var client = await factory.CreateSignedInClientAsync();

        var response = await client.PostAsJsonAsync("/api/programs/import",
            new ImportProgramRequest("bad.csv", "Day 1 - Legs,,\nSquat,4 set,10per"), Json);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>(Json);
        Assert.Contains(problem!.Errors["content"], e => e.Contains("Line 2"));
    }

    [Fact]
    public async Task Gym_workouts_accept_timed_cardio_without_sets()
    {
        var client = await factory.CreateSignedInClientAsync();

        var response = await client.PostAsJsonAsync("/api/workouts", new SaveWorkoutRequest(
            new DateOnly(2024, 5, 28), null, "Arms", RoutineType.Gym, null,
            [
                new SaveWorkoutItem("Curl", new TargetDto(Sets: 3, Reps: 12)),
                new SaveWorkoutItem("Cardio", new TargetDto(DurationMinutes: 20)),
            ]), Json);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }
}
