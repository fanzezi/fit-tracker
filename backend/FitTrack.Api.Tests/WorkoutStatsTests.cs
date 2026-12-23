using FitTrack.Api.Data;
using FitTrack.Api.Workouts;

namespace FitTrack.Api.Tests;

/// <summary>The dashboard math, without a database: build sessions in memory and check the numbers.</summary>
public class WorkoutStatsTests
{
    private static readonly DateOnly Today = new(2026, 12, 17); // a Thursday

    private static WorkoutSession Session(DateOnly date, RoutineType type, params (string Name, ItemTarget Actual)[] entries) =>
        new()
        {
            Name = $"{type} on {date}",
            Type = type,
            Date = date,
            CreatedAt = date.ToDateTime(TimeOnly.MinValue),
            Entries = entries.Select((e, i) => new SessionEntry { Name = e.Name, Position = i, Actual = e.Actual }).ToList(),
        };

    private static ItemTarget Lift(int sets, int reps, decimal? kg = null) => new() { Sets = sets, Reps = reps, WeightKg = kg };

    [Fact]
    public void Empty_history_gives_zeros_and_no_last_workout()
    {
        var stats = WorkoutStats.Compute([], Today);

        Assert.Equal(0, stats.TotalWorkouts);
        Assert.Null(stats.LastWorkout);
        Assert.Empty(stats.Exercises);
        Assert.Equal(4, stats.ByType.Count); // every type listed, even at zero
        Assert.Equal(WorkoutStats.Weeks, stats.Weekly.Count);
        Assert.All(stats.Weekly, w => Assert.Equal(0, w.Count));
    }

    [Fact]
    public void Totals_add_up_sets_reps_volume_distance_and_time()
    {
        var sessions = new[]
        {
            Session(Today, RoutineType.Gym, ("Bench press", Lift(4, 8, 60)), ("Push-ups", Lift(3, 15))),
            Session(Today.AddDays(-1), RoutineType.Running, ("Easy run", new ItemTarget { DistanceKm = 5.5m, DurationMinutes = 32 })),
            Session(Today.AddDays(-2), RoutineType.Yoga, ("Flow", new ItemTarget { DurationMinutes = 20 })),
        };

        var stats = WorkoutStats.Compute(sessions, Today);

        Assert.Equal(3, stats.TotalWorkouts);
        Assert.Equal(7, stats.TotalSets);                 // 4 + 3
        Assert.Equal(4 * 8 + 3 * 15, stats.TotalReps);    // 77
        Assert.Equal(4 * 8 * 60m, stats.TotalVolumeKg);   // push-ups have no weight
        Assert.Equal(5.5m, stats.TotalDistanceKm);
        Assert.Equal(52m, stats.TotalDurationMinutes);
    }

    [Fact]
    public void Counts_last_7_days_and_this_month()
    {
        var sessions = new[]
        {
            Session(Today, RoutineType.Gym),
            Session(Today.AddDays(-6), RoutineType.Gym),  // still inside the 7 days
            Session(Today.AddDays(-7), RoutineType.Gym),  // just outside
            Session(new DateOnly(2026, 11, 30), RoutineType.Gym), // last month
        };

        var stats = WorkoutStats.Compute(sessions, Today);

        Assert.Equal(2, stats.WorkoutsLast7Days);
        Assert.Equal(3, stats.WorkoutsThisMonth); // Dec 17, 11, 10
    }

    [Fact]
    public void Active_days_count_distinct_days_since_monday()
    {
        var sessions = new[]
        {
            Session(new DateOnly(2026, 12, 14), RoutineType.Gym),     // Monday
            Session(new DateOnly(2026, 12, 14), RoutineType.Running), // same day: counts once
            Session(new DateOnly(2026, 12, 17), RoutineType.Yoga),    // today
            Session(new DateOnly(2026, 12, 13), RoutineType.Gym),     // last week's Sunday
        };

        Assert.Equal(2, WorkoutStats.Compute(sessions, Today).ActiveDaysThisWeek);
    }

    [Fact]
    public void Last_workout_is_the_latest_day_then_latest_created()
    {
        var earlier = Session(Today.AddDays(-3), RoutineType.Yoga);
        var morning = Session(Today.AddDays(-1), RoutineType.Gym);
        var evening = Session(Today.AddDays(-1), RoutineType.Running);
        evening.CreatedAt = morning.CreatedAt.AddHours(10);

        var stats = WorkoutStats.Compute([earlier, evening, morning], Today);

        Assert.Equal(evening.Id, stats.LastWorkout!.Id);
        Assert.Equal(RoutineType.Running, stats.LastWorkout.Type);
    }

    [Fact]
    public void Weekly_counts_cover_12_weeks_starting_monday_oldest_first()
    {
        var sessions = new[]
        {
            Session(new DateOnly(2026, 12, 14), RoutineType.Gym), // Monday this week
            Session(new DateOnly(2026, 12, 17), RoutineType.Gym), // Thursday this week
            Session(new DateOnly(2026, 12, 13), RoutineType.Gym), // Sunday last week
            Session(new DateOnly(2026, 1, 1), RoutineType.Gym),   // too old to show
        };

        var stats = WorkoutStats.Compute(sessions, Today);

        Assert.Equal(new DateOnly(2026, 12, 14), stats.Weekly[^1].WeekStart);
        Assert.Equal(2, stats.Weekly[^1].Count);
        Assert.Equal(new DateOnly(2026, 12, 7), stats.Weekly[^2].WeekStart);
        Assert.Equal(1, stats.Weekly[^2].Count);
        Assert.Equal(new DateOnly(2026, 9, 28), stats.Weekly[0].WeekStart);
        Assert.All(stats.Weekly, w => Assert.Equal(DayOfWeek.Monday, w.WeekStart.DayOfWeek));
    }

    [Fact]
    public void Exercise_progress_tracks_last_and_best_weight_across_workouts()
    {
        var sessions = new[]
        {
            Session(Today.AddDays(-14), RoutineType.Gym, ("Bench press", Lift(3, 5, 70))),  // heaviest
            Session(Today.AddDays(-7), RoutineType.Gym, ("bench press ", Lift(4, 8, 60))),  // same exercise, other spelling
            Session(Today, RoutineType.Gym, ("Bench press", Lift(4, 8, 62.5m)), ("Squat", Lift(5, 5, 100))),
        };

        var stats = WorkoutStats.Compute(sessions, Today);

        var bench = Assert.Single(stats.Exercises, e => e.Name == "Bench press");
        Assert.Equal(3, bench.TimesLogged);
        Assert.Equal(Today, bench.LastDate);
        Assert.Equal(62.5m, bench.LastWeightKg);
        Assert.Equal(70m, bench.BestWeightKg);
        Assert.Equal(3 * 5 * 70m + 4 * 8 * 60m + 4 * 8 * 62.5m, bench.TotalVolumeKg);
        Assert.Equal(2, stats.Exercises.Count);
    }

    [Fact]
    public void By_type_counts_every_type_in_a_fixed_order()
    {
        var sessions = new[] { Session(Today, RoutineType.Running), Session(Today, RoutineType.Running), Session(Today, RoutineType.Gym) };

        var stats = WorkoutStats.Compute(sessions, Today);

        Assert.Equal([RoutineType.Gym, RoutineType.Yoga, RoutineType.Running, RoutineType.Other], stats.ByType.Select(t => t.Type));
        Assert.Equal([1, 0, 2, 0], stats.ByType.Select(t => t.Count));
    }
}
