using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Exercises;
using FitTrack.Api.Records;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Tests;

public class ExerciseHistoryTests
{
    private static readonly DateOnly Day = new(2026, 12, 1);

    private static WorkoutSession Workout(int day, RoutineType type, params SessionEntry[] entries) => new()
    {
        Name = $"Day {day}", Type = type, Date = Day.AddDays(day), Entries = [.. entries],
        CreatedAt = DateTimeOffset.UnixEpoch.AddDays(day),
    };

    private static SessionEntry Lift(string name, int reps, decimal? kg, int position = 0) =>
        new() { Name = name, Position = position, Actual = new ItemTarget { Sets = 3, Reps = reps, WeightKg = kg } };

    [Fact]
    public void Lists_each_exercise_once_with_how_often_and_when()
    {
        WorkoutSession[] workouts =
        [
            Workout(0, RoutineType.Gym, Lift("bench press", 10, 60)),
            Workout(3, RoutineType.Gym, Lift("Bench press ", 8, 65), Lift("Bench press", 6, 70, 1)),
            Workout(1, RoutineType.Yoga, new SessionEntry { Name = "Flow", Actual = new ItemTarget { DurationMinutes = 20 } }),
        ];
        workouts[1].Entries.Add(Lift("Squat", 5, 100, 2));
        var unfinished = Workout(9, RoutineType.Gym, Lift("Deadlift", 5, 120));
        unfinished.InProgress = true;

        var list = ExerciseHistory.List([.. workouts, unfinished]);

        Assert.Equal(["Bench press", "Squat", "Flow"], list.Select(e => e.Name));
        Assert.Equal((2, Day, Day.AddDays(3)), (list[0].TimesLogged, list[0].FirstDate, list[0].LastDate));
        Assert.Equal(RoutineType.Yoga, list[2].Type);
    }

    [Fact]
    public void History_is_newest_first_with_each_workouts_best_and_new_records()
    {
        WorkoutSession[] workouts =
        [
            Workout(0, RoutineType.Gym, Lift("Bench press", 10, 60)),
            Workout(3, RoutineType.Gym, Lift("Bench press", 8, 65), Lift("bench press", 12, null, 1)),
            Workout(5, RoutineType.Gym, Lift("Squat", 5, 100)),
        ];

        var history = ExerciseHistory.For(" BENCH PRESS", workouts)!;

        Assert.Equal("Bench press", history.Name); // as written in the latest workout
        Assert.Equal([Day.AddDays(3), Day], history.Sessions.Select(s => s.Date));
        var latest = history.Sessions[0];
        Assert.Equal(2, latest.Parts.Count);
        Assert.Equal(65, latest.Values[RecordKind.HeaviestWeight]);
        Assert.False(latest.Values.ContainsKey(RecordKind.MostReps)); // a weighted lift
        Assert.Equal([RecordKind.HeaviestWeight, RecordKind.OneRepMax], latest.NewRecords);
        Assert.Empty(history.Sessions[1].NewRecords);
        Assert.Contains(history.Records, r => r is { Kind: RecordKind.HeaviestWeight, Value: 65 });

        Assert.Null(ExerciseHistory.For("Deadlift", workouts));
    }
}

[Collection("api")]
public class ExerciseEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    [Fact]
    public async Task Exercises_need_a_signed_in_user() =>
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/api/exercises")).StatusCode);

    [Fact]
    public async Task Lists_and_shows_only_your_own_exercises()
    {
        var client = await factory.CreateSignedInClientAsync();
        const string mine = "History test row / wide grip";
        try
        {
            await factory.WithDbAsync(async db =>
            {
                var me = await db.Users.SingleAsync(u => u.DevKey == FitTrack.Api.Auth.DevLogin.TestUserKey);
                db.WorkoutSessions.Add(new WorkoutSession
                {
                    UserId = me.Id, Name = "History test", Type = RoutineType.Gym, Date = new DateOnly(2024, 2, 2),
                    Entries = [new SessionEntry { Name = mine, Actual = new ItemTarget { Sets = 3, Reps = 10, WeightKg = 30 } }],
                });
                db.WorkoutSessions.Add(new WorkoutSession
                {
                    User = new User { DisplayName = "Stranger" }, Name = "Theirs", Type = RoutineType.Gym, Date = new DateOnly(2024, 2, 2),
                    Entries = [new SessionEntry { Name = "History test secret lift", Actual = new ItemTarget { Sets = 1, Reps = 1, WeightKg = 99 } }],
                });
                return await db.SaveChangesAsync();
            });

            var list = await client.GetFromJsonAsync<List<ExerciseSummary>>("/api/exercises", Json);
            Assert.Contains(list!, e => e.Name == mine);
            Assert.DoesNotContain(list!, e => e.Name == "History test secret lift");

            var history = await client.GetFromJsonAsync<ExerciseHistoryResponse>(
                $"/api/exercises/history?name={Uri.EscapeDataString(mine)}", Json);
            Assert.Equal(30, history!.Sessions.Single().Values[RecordKind.HeaviestWeight]);

            var secret = await client.GetAsync($"/api/exercises/history?name={Uri.EscapeDataString("History test secret lift")}");
            Assert.Equal(HttpStatusCode.NotFound, secret.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/exercises/history?name=%20")).StatusCode);
        }
        finally
        {
            await factory.WithDbAsync(db => db.WorkoutSessions.Where(s => s.Name == "History test").ExecuteDeleteAsync());
        }
    }
}
