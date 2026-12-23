using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Records;
using FitTrack.Api.Routines;
using FitTrack.Api.Workouts;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Tests;

[Collection("api")]
public class RecordEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    // A name no other test uses, since the test user is shared.
    private const string Exercise = "Records test press";

    private static SaveWorkoutRequest Lift(DateOnly date, decimal kg) => new(
        date, null, "Records test", RoutineType.Gym, null,
        [new SaveWorkoutItem(Exercise, new TargetDto(Sets: 3, Reps: 5, WeightKg: kg))]);

    [Fact]
    public async Task Records_need_a_signed_in_user() =>
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/api/records")).StatusCode);

    [Fact]
    public async Task Saving_a_better_workout_returns_its_records_and_the_list_has_the_best()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2024, 3, 4);
        try
        {
            var first = await (await client.PostAsJsonAsync("/api/workouts", Lift(day, 50), Json)).Content.ReadFromJsonAsync<WorkoutDetail>(Json);
            Assert.Empty(first!.Records);

            var response = await client.PostAsJsonAsync("/api/workouts", Lift(day.AddDays(2), 55), Json);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var second = await response.Content.ReadFromJsonAsync<WorkoutDetail>(Json);
            Assert.Contains(second!.Records, r => r is { Kind: RecordKind.HeaviestWeight, Value: 55, Previous: 50 });

            // Also when opened later.
            var opened = await client.GetFromJsonAsync<WorkoutDetail>($"/api/workouts/{second.Id}", Json);
            Assert.Equal(second.Records, opened!.Records);

            var list = await client.GetFromJsonAsync<List<ExerciseRecords>>("/api/records", Json);
            var mine = list!.Single(e => e.Exercise == Exercise);
            Assert.Contains(mine.Records, r => r is { Kind: RecordKind.HeaviestWeight, Value: 55 } && r.WorkoutId == second.Id);

            // Deleting the better workout makes the first the best again.
            await client.DeleteAsync($"/api/workouts/{second.Id}");
            list = await client.GetFromJsonAsync<List<ExerciseRecords>>("/api/records", Json);
            Assert.Equal(50, list!.Single(e => e.Exercise == Exercise).Records.Single(r => r.Kind == RecordKind.HeaviestWeight).Value);
        }
        finally
        {
            await factory.WithDbAsync(db => db.WorkoutSessions.Where(s => s.Name == "Records test").ExecuteDeleteAsync());
        }
    }

    [Fact]
    public async Task Someone_elses_workouts_never_count()
    {
        var client = await factory.CreateSignedInClientAsync();
        await factory.WithDbAsync(async db =>
        {
            var stranger = new User { DisplayName = "Stranger" };
            foreach (var kg in new[] { 100m, 200m })
            {
                db.WorkoutSessions.Add(new WorkoutSession
                {
                    User = stranger, Name = "Theirs", Type = RoutineType.Gym, Date = new DateOnly(2024, 1, (int)kg / 100),
                    Entries = [new SessionEntry { Name = "Stranger lift", Actual = new ItemTarget { Sets = 1, Reps = 1, WeightKg = kg } }],
                });
            }
            return await db.SaveChangesAsync();
        });

        var list = await client.GetFromJsonAsync<List<ExerciseRecords>>("/api/records", Json);
        Assert.DoesNotContain(list!, e => e.Exercise == "Stranger lift");
    }
}
