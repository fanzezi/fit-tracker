using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using FitTrack.Api.Programs;
using FitTrack.Api.Routines;
using FitTrack.Api.Workouts;
using Microsoft.AspNetCore.Mvc;

namespace FitTrack.Api.Tests;

/// <summary>Focus mode: one workout in progress at a time, logged set by set.</summary>
[Collection("api")]
public class FocusEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    private static readonly DateOnly Today = new(2024, 6, 3);

    private const string Csv = """
        Program:,,
        Focus test,,
        Day 1 - Legs,,
        Squat,3 set,10 rep
        Leg press (wide stance),4 superset,10 rep
        Leg press (narrow stance),,10 rep
        Leg extensions,3 set,dropset
        20min Cardio,,
        Day 2 - Arms,,
        Curl,3 set,12 rep
        """;

    /// <summary>A signed-in client following a fresh copy of the test program, with nothing in progress.</summary>
    private async Task<(HttpClient Client, ActiveProgram Active)> Following()
    {
        var client = await factory.CreateSignedInClientAsync();
        await DiscardOngoing(client);
        var imported = await client.PostAsJsonAsync("/api/programs/import", new ImportProgramRequest("t.csv", Csv), Json);
        var program = (await imported.Content.ReadFromJsonAsync<ProgramSummary>(Json))!;
        var started = await client.PostAsync($"/api/programs/{program.Id}/start", null);
        return (client, (await started.Content.ReadFromJsonAsync<ActiveProgram>(Json))!);
    }

    private static async Task DiscardOngoing(HttpClient client)
    {
        var live = await client.GetAsync("/api/workouts/live");
        if (live.StatusCode == HttpStatusCode.OK)
        {
            var ongoing = (await live.Content.ReadFromJsonAsync<OngoingWorkout>(Json))!;
            await client.DeleteAsync($"/api/workouts/{ongoing.Id}");
        }
    }

    private static async Task<FocusWorkout> StartDay(HttpClient client, Guid dayId)
    {
        var response = await client.PostAsJsonAsync("/api/workouts/live", new StartFocusRequest(dayId, null, Today), Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<FocusWorkout>(Json))!;
    }

    private static Task<HttpResponseMessage> Save(HttpClient client, FocusWorkout w, int current, params (int Index, SetDto[] Sets)[] entries) =>
        client.PutAsJsonAsync($"/api/workouts/{w.Id}/focus",
            new SaveFocusRequest(current, null, entries.Select(e => new FocusEntryUpdate(w.Entries[e.Index].Id, e.Sets.ToList())).ToList()),
            Json);

    [Fact]
    public async Task Starting_a_program_day_copies_its_plan()
    {
        var (client, active) = await Following();

        var w = await StartDay(client, active.NextDay!.Id);

        Assert.True(w.InProgress);
        Assert.Equal("Focus test · Day 1 · Legs", w.Name);
        Assert.Equal(["Squat", "Leg press (wide stance)", "Leg press (narrow stance)", "Leg extensions", "Cardio"], w.Entries.Select(e => e.Name));
        Assert.Equal((3, 10), (w.Entries[0].Plan.Sets!.Value, w.Entries[0].Plan.Reps!.Value));
        Assert.Equal([null, 1, 1, null, null], w.Entries.Select(e => e.SupersetGroup));
        Assert.True(w.Entries[3].Dropset);
        Assert.Equal(20m, w.Entries[4].Plan.DurationMinutes);

        var ongoing = await client.GetFromJsonAsync<OngoingWorkout>("/api/workouts/live", Json);
        Assert.Equal(w.Id, ongoing!.Id);
    }

    [Fact]
    public async Task Only_one_workout_can_be_in_progress()
    {
        var (client, active) = await Following();
        var first = await StartDay(client, active.NextDay!.Id);

        var again = await client.PostAsJsonAsync("/api/workouts/live", new StartFocusRequest(active.NextDay.Id, null, Today), Json);

        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        var problem = await again.Content.ReadFromJsonAsync<JsonElement>(Json);
        Assert.Equal(first.Id, problem.GetProperty("workoutId").GetGuid());
    }

    [Fact]
    public async Task Sets_are_saved_one_by_one_and_finishing_completes_the_day()
    {
        var (client, active) = await Following();
        var w = await StartDay(client, active.NextDay!.Id);

        var saved = await Save(client, w, 1, (0, [new(8, 60, null), new(10, 55, null), new(12, 50, null)]));
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        w = (await saved.Content.ReadFromJsonAsync<FocusWorkout>(Json))!;
        Assert.Equal(1, w.CurrentEntry);
        Assert.Equal([8, 10, 12], w.Entries[0].Sets.Select(s => s.Reps!.Value));

        // Not counted anywhere while in progress.
        var stats = await client.GetFromJsonAsync<StatsResponse>("/api/stats?today=2024-06-03", Json);
        Assert.DoesNotContain(stats!.Exercises, e => e.Name == "Squat" && e.LastDate == Today);
        var stillDay1 = await client.GetFromJsonAsync<ActiveProgram>("/api/programs/active", Json);
        Assert.Equal(active.NextDay.Id, stillDay1!.NextDay!.Id);

        await Save(client, w, 4, (4, [new(null, null, 22)]));
        var finished = await client.PostAsJsonAsync($"/api/workouts/{w.Id}/finish", new FinishFocusRequest(Today), Json);
        Assert.Equal(HttpStatusCode.OK, finished.StatusCode);

        var detail = (await finished.Content.ReadFromJsonAsync<WorkoutDetail>(Json))!;
        Assert.False(detail.InProgress);
        Assert.True(detail.PerSet);
        // Skipped exercises are dropped; the logged ones get a one-line summary.
        Assert.Equal(["Squat", "Cardio"], detail.Items.Select(i => i.Name));
        Assert.Equal((3, (int?)null, 60m), (detail.Items[0].Actual.Sets!.Value, detail.Items[0].Actual.Reps, detail.Items[0].Actual.WeightKg!.Value));
        Assert.Equal(22m, detail.Items[1].Actual.DurationMinutes);

        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/workouts/live")).StatusCode);
        var next = await client.GetFromJsonAsync<ActiveProgram>("/api/programs/active", Json);
        Assert.Equal("Arms", next!.NextDay!.Name);

        // Volume counts each set: 8×60 + 10×55 + 12×50.
        var summary = (await client.GetFromJsonAsync<List<WorkoutSummary>>("/api/workouts?from=2024-06-03&to=2024-06-03", Json))!
            .Single(s => s.Id == w.Id);
        Assert.Equal(480m + 550m + 600m, summary.VolumeKg);
    }

    [Fact]
    public async Task Shows_last_time_and_best_from_earlier_workouts()
    {
        var (client, active) = await Following();
        // Earlier, logged the old way: 3 × 10 × 70 kg squats.
        await client.PostAsJsonAsync("/api/workouts", new SaveWorkoutRequest(new DateOnly(2024, 6, 1), null, "Old", RoutineType.Gym, null,
            [new SaveWorkoutItem("squat", new TargetDto(Sets: 3, Reps: 10, WeightKg: 70))]), Json);
        // Even earlier, set by set.
        await client.PostAsJsonAsync("/api/workouts", new SaveWorkoutRequest(new DateOnly(2024, 5, 1), null, "Older", RoutineType.Gym, null,
            [new SaveWorkoutItem("Squat", new TargetDto(Sets: 1, Reps: 5, WeightKg: 90))]), Json);

        var w = await StartDay(client, active.NextDay!.Id);

        var squat = w.Entries[0];
        Assert.Equal(new DateOnly(2024, 6, 1), squat.Last!.Date);
        Assert.Equal((10, 70m), (squat.Last.Set.Reps!.Value, squat.Last.Set.WeightKg!.Value));
        Assert.Equal((5, 90m), (squat.Best!.Set.Reps!.Value, squat.Best.Set.WeightKg!.Value));
        Assert.Equal(new DateOnly(2024, 5, 1), squat.Best.Date);
        Assert.Null(w.Entries[1].Last);
    }

    [Fact]
    public async Task Bad_sets_are_refused_with_their_keys()
    {
        var (client, active) = await Following();
        var w = await StartDay(client, active.NextDay!.Id);

        var response = await Save(client, w, 0, (0, [new(0, 60, null), new(null, 20, null)]));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>(Json);
        Assert.Contains("entries[0].sets[0].reps", problem!.Errors.Keys);
        Assert.Contains("entries[0].sets[1]", problem.Errors.Keys);
    }

    [Fact]
    public async Task Finishing_needs_a_logged_set_and_discarding_deletes_it()
    {
        var (client, active) = await Following();
        var w = await StartDay(client, active.NextDay!.Id);

        var finish = await client.PostAsJsonAsync($"/api/workouts/{w.Id}/finish", new FinishFocusRequest(Today), Json);
        Assert.Equal(HttpStatusCode.BadRequest, finish.StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/workouts/{w.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/workouts/live")).StatusCode);
    }

    [Fact]
    public async Task Set_by_set_workouts_cant_be_overwritten_by_the_form()
    {
        var (client, active) = await Following();
        var w = await StartDay(client, active.NextDay!.Id);
        await Save(client, w, 0, (0, [new(8, 60, null)]));
        await client.PostAsJsonAsync($"/api/workouts/{w.Id}/finish", new FinishFocusRequest(Today), Json);

        var put = await client.PutAsJsonAsync($"/api/workouts/{w.Id}", new SaveWorkoutRequest(Today, null, "Edited", RoutineType.Gym, null,
            [new SaveWorkoutItem("Squat", new TargetDto(Sets: 1, Reps: 1))]), Json);
        Assert.Equal(HttpStatusCode.Conflict, put.StatusCode);

        // …but focus mode can still edit it after finishing.
        var reopened = await client.GetFromJsonAsync<FocusWorkout>($"/api/workouts/{w.Id}/focus", Json);
        Assert.False(reopened!.InProgress);
        Assert.Equal(HttpStatusCode.OK, (await Save(client, reopened, 0, (0, [new(9, 60, null)]))).StatusCode);
    }

    [Fact]
    public async Task Starts_from_a_gym_routine_but_not_from_others_or_other_peoples()
    {
        var client = await factory.CreateSignedInClientAsync();
        await DiscardOngoing(client);
        var routineId = await factory.WithDbAsync(async db =>
        {
            var userId = db.Users.Single(u => u.DevKey == DevLogin.TestUserKey).Id;
            var routine = new Routine
            {
                UserId = userId, Name = "Push", Type = RoutineType.Gym,
                Items = [new RoutineItem { Name = "Bench", Position = 0, Target = new ItemTarget { Sets = 3, Reps = 8, WeightKg = 60 } }],
            };
            var run = new Routine { UserId = userId, Name = "Run", Type = RoutineType.Running, Items = [new RoutineItem { Name = "Run", Target = new ItemTarget { DistanceKm = 5 } }] };
            db.AddRange(routine, run);
            await db.SaveChangesAsync();
            return (routine.Id, run.Id);
        });

        var running = await client.PostAsJsonAsync("/api/workouts/live", new StartFocusRequest(null, routineId.Item2, Today), Json);
        Assert.Equal(HttpStatusCode.BadRequest, running.StatusCode);
        var other = await client.PostAsJsonAsync("/api/workouts/live", new StartFocusRequest(null, Guid.NewGuid(), Today), Json);
        Assert.Equal(HttpStatusCode.BadRequest, other.StatusCode);

        var gym = await client.PostAsJsonAsync("/api/workouts/live", new StartFocusRequest(null, routineId.Item1, Today), Json);
        Assert.Equal(HttpStatusCode.Created, gym.StatusCode);
        var w = (await gym.Content.ReadFromJsonAsync<FocusWorkout>(Json))!;
        Assert.Equal("Push", w.Name);
        Assert.Equal(60m, w.Entries[0].Plan.WeightKg);
        await client.DeleteAsync($"/api/workouts/{w.Id}");
    }
}
