using FitTrack.Api.Data;
using FitTrack.Api.Profile;

namespace FitTrack.Api.Tests;

/// <summary>All-time profile numbers and badges, without a database.</summary>
public class LifetimeStatsTests
{
    private static readonly DateOnly Today = new(2026, 12, 22);

    private static WorkoutSession Session(DateOnly date, RoutineType type, params (string Name, ItemTarget Actual)[] entries) =>
        new()
        {
            Name = $"{type} on {date}",
            Type = type,
            Date = date,
            CreatedAt = date.ToDateTime(TimeOnly.MinValue),
            Entries = entries.Select((e, i) => new SessionEntry { Name = e.Name, Position = i, Actual = e.Actual }).ToList(),
        };

    private static ItemTarget Lift(int sets, int reps, decimal kg) => new() { Sets = sets, Reps = reps, WeightKg = kg };
    private static ItemTarget Run(decimal km, decimal min) => new() { DistanceKm = km, DurationMinutes = min };

    [Fact]
    public void No_workouts_gives_zeros()
    {
        var stats = LifetimeStats.Compute([], Today);

        Assert.Equal((0, 0, 0, 0), (stats.TotalWorkouts, stats.ActiveDays, stats.LongestStreakDays, stats.CurrentStreakDays));
        Assert.Null(stats.FirstWorkout);
        Assert.Null(stats.FavouriteType);
        Assert.Null(stats.FavouriteExercise);
    }

    [Fact]
    public void Totals_favourites_and_streaks()
    {
        var sessions = new[]
        {
            Session(Today.AddDays(-10), RoutineType.Gym, ("bench press", Lift(3, 10, 50))),
            Session(Today.AddDays(-3), RoutineType.Running, ("Run", Run(5, 30))),
            Session(Today.AddDays(-2), RoutineType.Gym, ("Bench press", Lift(4, 8, 60)), ("Row", Lift(3, 10, 40))),
            Session(Today.AddDays(-1), RoutineType.Gym, ("Squat", Lift(5, 5, 80))),
            Session(Today.AddDays(-1), RoutineType.Yoga, ("Flow", new ItemTarget { DurationMinutes = 20 })),
        };

        var stats = LifetimeStats.Compute(sessions, Today);

        Assert.Equal(5, stats.TotalWorkouts);
        Assert.Equal(4, stats.ActiveDays);
        Assert.Equal(Today.AddDays(-10), stats.FirstWorkout);
        Assert.Equal(50, stats.TotalMinutes);
        Assert.Equal(5, stats.TotalDistanceKm);
        Assert.Equal(1500 + 1920 + 1200 + 2000, stats.TotalVolumeKg);
        Assert.Equal(3 + 4 + 3 + 5, stats.TotalSets); // the run and the yoga flow have no sets
        Assert.Equal(3, stats.LongestStreakDays);       // -3, -2, -1
        Assert.Equal(3, stats.CurrentStreakDays);       // not trained yet today: still running
        Assert.Equal(RoutineType.Gym, stats.FavouriteType);
        Assert.Equal(new FavouriteExercise("Bench press", 2), stats.FavouriteExercise); // as written last time
    }

    [Fact]
    public void A_missed_day_ends_the_current_streak()
    {
        var stats = LifetimeStats.Compute([Session(Today.AddDays(-2), RoutineType.Gym)], Today);
        Assert.Equal(0, stats.CurrentStreakDays);
        Assert.Equal(1, stats.LongestStreakDays);
    }
}
