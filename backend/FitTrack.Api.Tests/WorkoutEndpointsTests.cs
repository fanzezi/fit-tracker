using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Routines;
using FitTrack.Api.Workouts;
using Microsoft.AspNetCore.Mvc;

namespace FitTrack.Api.Tests;

/// <summary>Shares the test database with other classes, so each test uses its own dates (in 2024).</summary>
[Collection("api")]
public class WorkoutEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    private static SaveWorkoutRequest Gym(DateOnly date, Guid? routineId = null) => new(
        date,
        routineId,
        "Push day",
        RoutineType.Gym,
        "Felt strong",
        [
            new SaveWorkoutItem("Bench press", new TargetDto(Sets: 4, Reps: 8, WeightKg: 62.5m)),
            new SaveWorkoutItem("Push-ups", new TargetDto(Sets: 3, Reps: 15)),
        ]);

    private static async Task<WorkoutDetail> Log(HttpClient client, SaveWorkoutRequest request)
    {
        var response = await client.PostAsJsonAsync("/api/workouts", request, Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<WorkoutDetail>(Json))!;
    }

    [Fact]
    public async Task Requires_sign_in()
    {
        var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/workouts")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/stats")).StatusCode);
    }

    [Fact]
    public async Task Log_then_read_back_with_summary_numbers()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2024, 2, 10);

        var created = await Log(client, Gym(day));

        Assert.Equal(["Bench press", "Push-ups"], created.Items.Select(i => i.Name));
        Assert.Equal(62.5m, created.Items[0].Actual.WeightKg);

        var list = await client.GetFromJsonAsync<List<WorkoutSummary>>("/api/workouts?from=2024-02-10&to=2024-02-10", Json);
        var summary = Assert.Single(list!);
        Assert.Equal(2, summary.ExerciseCount);
        Assert.Equal(4 * 8 * 62.5m, summary.VolumeKg);
    }

    [Fact]
    public async Task Update_replaces_values_and_delete_removes()
    {
        var client = await factory.CreateSignedInClientAsync();
        var created = await Log(client, Gym(new DateOnly(2024, 2, 11)));

        var changed = Gym(new DateOnly(2024, 2, 12)) with
        {
            Items = [new SaveWorkoutItem("Bench press", new TargetDto(Sets: 5, Reps: 5, WeightKg: 70))],
        };
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"/api/workouts/{created.Id}", changed, Json)).StatusCode);

        var fetched = await client.GetFromJsonAsync<WorkoutDetail>($"/api/workouts/{created.Id}", Json);
        Assert.Equal(new DateOnly(2024, 2, 12), fetched!.Date);
        Assert.Equal(70m, Assert.Single(fetched.Items).Actual.WeightKg);

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/workouts/{created.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/workouts/{created.Id}")).StatusCode);
    }

    [Fact]
    public async Task Deleting_the_routine_keeps_the_logged_workout()
    {
        var client = await factory.CreateSignedInClientAsync();
        var routineResponse = await client.PostAsJsonAsync("/api/routines",
            new SaveRoutineRequest("Push day", RoutineType.Gym, null,
                [new SaveRoutineItem("Bench press", new TargetDto(Sets: 4, Reps: 8))]), Json);
        var routine = (await routineResponse.Content.ReadFromJsonAsync<RoutineDetail>(Json))!;

        var workout = await Log(client, Gym(new DateOnly(2024, 2, 13), routine.Id));
        Assert.Equal(routine.Id, workout.RoutineId);

        await client.DeleteAsync($"/api/routines/{routine.Id}");

        var fetched = await client.GetFromJsonAsync<WorkoutDetail>($"/api/workouts/{workout.Id}", Json);
        Assert.Null(fetched!.RoutineId);
        Assert.Equal("Push day", fetched.Name);
        Assert.Equal(2, fetched.Items.Count);
    }

    [Fact]
    public async Task Cannot_link_someone_elses_routine_or_see_their_workouts()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2024, 2, 14);

        var (theirRoutineId, theirWorkoutId) = await factory.WithDbAsync(async db =>
        {
            var stranger = new User { DisplayName = "Stranger" };
            var routine = new Routine { Name = "Theirs", Type = RoutineType.Gym, User = stranger };
            var workout = new WorkoutSession { Name = "Theirs", Type = RoutineType.Gym, Date = day, User = stranger };
            db.AddRange(routine, workout);
            await db.SaveChangesAsync();
            return (routine.Id, workout.Id);
        });

        var link = await client.PostAsJsonAsync("/api/workouts", Gym(day, theirRoutineId), Json);
        Assert.Equal(HttpStatusCode.BadRequest, link.StatusCode);
        var problem = await link.Content.ReadFromJsonAsync<ValidationProblemDetails>(Json);
        Assert.Contains("routineId", problem!.Errors.Keys);

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/workouts/{theirWorkoutId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync($"/api/workouts/{theirWorkoutId}")).StatusCode);
        var list = await client.GetFromJsonAsync<List<WorkoutSummary>>("/api/workouts?from=2024-02-14&to=2024-02-14", Json);
        Assert.Empty(list!);
    }

    public static TheoryData<SaveWorkoutRequest, string> InvalidRequests => new()
    {
        { Gym(new DateOnly(2024, 3, 1)) with { Name = " " }, "name" },
        { Gym(DateOnly.FromDateTime(DateTime.UtcNow).AddDays(5)), "date" },
        { Gym(new DateOnly(2024, 3, 1)) with { Items = [new SaveWorkoutItem("Bench", new TargetDto(Sets: 4))] }, "items[0].actual.reps" },
        { Gym(new DateOnly(2024, 3, 1)) with { Type = RoutineType.Yoga }, "items[0].actual.sets" },
        { Gym(new DateOnly(2024, 3, 1)) with { Type = RoutineType.Running, Items = [new SaveWorkoutItem("Run", new TargetDto())] }, "items[0].actual" },
    };

    [Theory]
    [MemberData(nameof(InvalidRequests))]
    public async Task Invalid_workouts_are_rejected_with_field_errors(SaveWorkoutRequest request, string expectedKey)
    {
        var client = await factory.CreateSignedInClientAsync();

        var response = await client.PostAsJsonAsync("/api/workouts", request, Json);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>(Json);
        Assert.Contains(expectedKey, problem!.Errors.Keys);
    }

    [Fact]
    public async Task Stats_include_a_newly_logged_workout()
    {
        var client = await factory.CreateSignedInClientAsync();
        var before = (await client.GetFromJsonAsync<StatsResponse>("/api/stats?today=2024-02-20", Json))!;

        await Log(client, Gym(new DateOnly(2024, 2, 20)));

        var after = (await client.GetFromJsonAsync<StatsResponse>("/api/stats?today=2024-02-20", Json))!;
        Assert.Equal(before.TotalWorkouts + 1, after.TotalWorkouts);
        Assert.Equal(before.TotalVolumeKg + 4 * 8 * 62.5m, after.TotalVolumeKg);
        Assert.NotNull(after.LastWorkout);
        Assert.Contains(after.Exercises, e => e.Name == "Bench press");
    }
}
