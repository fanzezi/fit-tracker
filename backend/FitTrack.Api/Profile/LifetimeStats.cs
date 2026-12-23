using FitTrack.Api.Data;
using FitTrack.Api.Records;
using FitTrack.Api.Workouts;

namespace FitTrack.Api.Profile;

public record FavouriteExercise(string Name, int TimesLogged);

public record LifetimeStatsResponse(
    int TotalWorkouts,
    int ActiveDays,
    DateOnly? FirstWorkout,
    decimal TotalMinutes,
    decimal TotalDistanceKm,
    decimal TotalVolumeKg,
    int TotalSets,
    int LongestStreakDays,
    int CurrentStreakDays,
    RoutineType? FavouriteType,
    FavouriteExercise? FavouriteExercise);

/// <summary>
/// All-time numbers for the profile page, from one user's finished workouts.
/// Pure (no database, no clock): "today" is passed in.
/// </summary>
public static class LifetimeStats
{
    public static LifetimeStatsResponse Compute(IReadOnlyCollection<WorkoutSession> sessions, DateOnly today)
    {
        var ordered = sessions.OrderBy(s => s.Date).ThenBy(s => s.CreatedAt).ToList();
        var days = ordered.Select(s => s.Date).Distinct().ToList(); // already in order

        return new LifetimeStatsResponse(
            TotalWorkouts: ordered.Count,
            ActiveDays: days.Count,
            FirstWorkout: ordered.Count > 0 ? ordered[0].Date : null,
            TotalMinutes: ordered.Sum(s => s.Entries.Sum(e => e.Actual.DurationMinutes ?? 0)),
            TotalDistanceKm: ordered.Sum(Distance),
            TotalVolumeKg: ordered.Sum(Volume),
            // Sets with reps only: a run or a timed pose is not a "set".
            TotalSets: ordered.Sum(s => s.Entries.Sum(e => WorkoutMath.SetsOf(e).Count(x => x.Reps != null))),
            LongestStreakDays: Streaks(days).Select(x => x.Length).DefaultIfEmpty(0).Max(),
            CurrentStreakDays: CurrentStreak(days, today),
            FavouriteType: ordered.Count == 0 ? null : ordered
                .GroupBy(s => s.Type)
                .OrderByDescending(g => g.Count())
                .ThenByDescending(g => g.Max(s => s.Date))
                .First().Key,
            FavouriteExercise: Favourite(ordered));
    }

    private static decimal Distance(WorkoutSession s) => s.Entries.Sum(e => e.Actual.DistanceKm ?? 0);
    private static decimal Volume(WorkoutSession s) => s.Entries.Sum(WorkoutMath.VolumeKg);

    /// <summary>Runs of training days in a row: each run's last day and length.</summary>
    private static IEnumerable<(DateOnly End, int Length)> Streaks(List<DateOnly> days)
    {
        var length = 0;
        for (var i = 0; i < days.Count; i++)
        {
            length = i > 0 && days[i].DayNumber == days[i - 1].DayNumber + 1 ? length + 1 : 1;
            yield return (days[i], length);
        }
    }

    /// <summary>Days in a row up to today. Not training yet today doesn't break it; missing yesterday does.</summary>
    private static int CurrentStreak(List<DateOnly> days, DateOnly today)
    {
        var last = Streaks(days.Where(d => d <= today).ToList()).LastOrDefault();
        return last.Length > 0 && last.End >= today.AddDays(-1) ? last.Length : 0;
    }

    /// <summary>The exercise in the most workouts, named as in the latest of them. Ties: the most recent.</summary>
    private static FavouriteExercise? Favourite(List<WorkoutSession> ordered)
    {
        var best = ordered
            .SelectMany(s => s.Entries.Select(e => (s.Date, e.Name, Key: PersonalRecords.Key(e.Name), Session: s.Id)))
            .Where(x => x.Key.Length > 0)
            .GroupBy(x => x.Key)
            .Select(g => (Name: g.Last().Name.Trim(), Times: g.Select(x => x.Session).Distinct().Count(), Last: g.Max(x => x.Date)))
            .OrderByDescending(x => x.Times)
            .ThenByDescending(x => x.Last)
            .FirstOrDefault();
        return best.Name is null ? null : new FavouriteExercise(best.Name, best.Times);
    }
}
