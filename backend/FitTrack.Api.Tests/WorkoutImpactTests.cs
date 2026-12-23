using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Goals;
using FitTrack.Api.Routines;
using FitTrack.Api.Workouts;

namespace FitTrack.Api.Tests;

/// <summary>What a workout did for your goals and challenge (the "Good job!" screen), without a database.</summary>
public class WorkoutImpactTests
{
    private static readonly DateOnly Monday = new(2026, 12, 14);
    private static readonly DateOnly Wednesday = Monday.AddDays(2);
    private static readonly DateOnly Today = new(2026, 12, 18);

    private static WorkoutSession Session(DateOnly date, RoutineType type = RoutineType.Running, decimal km = 5) => new()
    {
        Id = Guid.NewGuid(),
        Name = "Workout",
        Type = type,
        Date = date,
        Entries = [new SessionEntry { Name = "Run", Actual = new ItemTarget { DistanceKm = km > 0 ? km : null } }],
    };

    private static Goal Goal(GoalMetric metric, decimal target, RoutineType? type = null, DateOnly? start = null, DateOnly? end = null) =>
        new() { Metric = metric, Target = target, Type = type, StartDate = start ?? Monday.AddDays(-14), EndDate = end };

    [Fact]
    public void Shows_the_week_before_and_after_and_when_it_reached_the_goal()
    {
        var earlier = Session(Monday);
        var workout = Session(Wednesday);
        var days = Goal(GoalMetric.Days, 2);

        var impact = WorkoutImpact.Compute(workout, [days], null, [earlier, workout], [], Today);

        var goal = Assert.Single(impact.Goals);
        Assert.Equal((1m, 2m), (goal.Before, goal.After));
        Assert.True(goal.JustReached);
        Assert.Equal(Monday, goal.WeekStart);
        Assert.Equal(1, goal.Streak); // the weeks before weren't reached
    }

    [Fact]
    public void Leaves_out_goals_the_workout_adds_nothing_to()
    {
        var first = Session(Wednesday);
        var second = Session(Wednesday, km: 0); // same day, and no distance
        var days = Goal(GoalMetric.Days, 3);
        var distance = Goal(GoalMetric.DistanceKm, 20);
        var workouts = Goal(GoalMetric.Workouts, 3);

        var impact = WorkoutImpact.Compute(second, [days, distance, workouts], null, [first, second], [], Today);

        var goal = Assert.Single(impact.Goals);
        Assert.Equal(GoalMetric.Workouts, goal.Metric);
        Assert.Equal((1m, 2m, false), (goal.Before, goal.After, goal.JustReached));
    }

    [Fact]
    public void Counts_only_goals_of_the_workouts_type_and_dates()
    {
        var workout = Session(Wednesday, RoutineType.Gym, km: 0);
        var runningOnly = Goal(GoalMetric.Workouts, 2, RoutineType.Running);
        var anyType = Goal(GoalMetric.Workouts, 2);
        var ended = Goal(GoalMetric.Workouts, 2, end: Monday.AddDays(1));
        var startsNextWeek = Goal(GoalMetric.Workouts, 2, start: Monday.AddDays(7));
        var startedThisFriday = Goal(GoalMetric.Workouts, 2, start: Monday.AddDays(4)); // its first week counts from Monday

        var impact = WorkoutImpact.Compute(
            workout, [runningOnly, anyType, ended, startsNextWeek, startedThisFriday], null, [workout], [], Today);

        Assert.Equal([anyType.Id, startedThisFriday.Id], impact.Goals.Select(g => g.GoalId));
    }

    [Fact]
    public void Shows_the_challenge_of_the_workouts_month_and_when_it_was_completed()
    {
        var earlier = Session(Monday, km: 15);
        var workout = Session(Wednesday, km: 8);
        var challenge = new MonthlyChallenge { Month = new DateOnly(2026, 12, 1), Metric = ChallengeMetric.DistanceKm, Target = 20 };

        var impact = WorkoutImpact.Compute(workout, [], challenge, [earlier, workout], [], Today);

        Assert.Equal(new ChallengeImpact(challenge.Month, ChallengeMetric.DistanceKm, 20, 15, 23, JustCompleted: true), impact.Challenge);

        // A workout in another month, or one that adds nothing to the challenge, leaves it out.
        var november = Session(new DateOnly(2026, 11, 30), km: 8);
        Assert.Null(WorkoutImpact.Compute(november, [], challenge, [earlier, november], [], Today).Challenge);
        var lifting = Session(Wednesday, RoutineType.Gym, km: 0);
        Assert.Null(WorkoutImpact.Compute(lifting, [], challenge, [earlier, lifting], [], Today).Challenge);
    }

    [Fact]
    public void A_workout_still_in_progress_has_done_nothing_yet()
    {
        var workout = Session(Wednesday);
        workout.InProgress = true;

        var impact = WorkoutImpact.Compute(workout, [Goal(GoalMetric.Workouts, 1)], null, [workout], [], Today);

        Assert.Empty(impact.Goals);
        Assert.Null(impact.Challenge);
    }
}

/// <summary>GET /api/workouts/{id}/impact, with a fresh account so no other test's goals get in the way.</summary>
[Collection("api")]
public class WorkoutImpactEndpointTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    [Fact]
    public async Task Tells_what_a_saved_workout_did_for_your_goals()
    {
        var client = await factory.CreateNewUserClientAsync($"Impact {Guid.NewGuid():N}");
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var goal = await (await client.PostAsJsonAsync("/api/goals", new SaveGoalRequest(GoalMetric.Workouts, null, 1, null), Json))
            .Content.ReadFromJsonAsync<GoalResponse>(Json);

        var saved = await client.PostAsJsonAsync("/api/workouts", new SaveWorkoutRequest(
            today, null, "Push day", RoutineType.Gym, null,
            [new SaveWorkoutItem("Bench press", new TargetDto(Sets: 3, Reps: 8, WeightKg: 60))]), Json);
        var workout = await saved.Content.ReadFromJsonAsync<WorkoutDetail>(Json);

        var impact = await client.GetFromJsonAsync<WorkoutImpactResponse>($"/api/workouts/{workout!.Id}/impact?today={today:yyyy-MM-dd}", Json);
        var moved = Assert.Single(impact!.Goals);
        Assert.Equal(goal!.Id, moved.GoalId);
        Assert.Equal((0m, 1m, true, 1), (moved.Before, moved.After, moved.JustReached, moved.Streak));
        Assert.Null(impact.Challenge);

        // Someone else's workout is not found.
        var stranger = await factory.CreateNewUserClientAsync($"Other {Guid.NewGuid():N}");
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"/api/workouts/{workout.Id}/impact")).StatusCode);
    }
}
