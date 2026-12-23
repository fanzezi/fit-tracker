using FitTrack.Api.Data;

namespace FitTrack.Api.Workouts;

public record StatsResponse(
    int TotalWorkouts,
    int WorkoutsLast7Days,
    int WorkoutsThisMonth,
    int ActiveDaysThisWeek,
    int TotalSets,
    int TotalReps,
    decimal TotalVolumeKg,
    decimal TotalDistanceKm,
    decimal TotalDurationMinutes,
    LastWorkout? LastWorkout,
    List<TypeCount> ByType,
    List<WeekCount> Weekly,
    List<ExerciseProgress> Exercises);

public record LastWorkout(Guid Id, DateOnly Date, string Name, RoutineType Type);

public record TypeCount(RoutineType Type, int Count);

/// <summary>Workouts in the week starting on <see cref="WeekStart"/> (a Monday).</summary>
public record WeekCount(DateOnly WeekStart, int Count);

public record ExerciseProgress(
    string Name,
    int TimesLogged,
    DateOnly LastDate,
    int? LastSets,
    int? LastReps,
    decimal? LastWeightKg,
    decimal? BestWeightKg,
    decimal TotalVolumeKg,
    decimal? LastDistanceKm,
    decimal? LastDurationMinutes);

/// <summary>
/// Dashboard numbers, computed in memory from one user's workouts.
/// Pure (no database, no clock) so it is easy to test; "today" is passed in.
/// </summary>
public static class WorkoutStats
{
    public const int Weeks = 12;
    public const int MaxExercises = 20;

    public static StatsResponse Compute(IReadOnlyCollection<WorkoutSession> sessions, DateOnly today)
    {
        var entries = sessions.SelectMany(s => s.Entries.Select(e => (Session: s, Entry: e))).ToList();

        var last = sessions
            .OrderByDescending(s => s.Date)
            .ThenByDescending(s => s.CreatedAt)
            .FirstOrDefault();

        return new StatsResponse(
            TotalWorkouts: sessions.Count,
            WorkoutsLast7Days: sessions.Count(s => s.Date > today.AddDays(-7) && s.Date <= today),
            WorkoutsThisMonth: sessions.Count(s => s.Date.Year == today.Year && s.Date.Month == today.Month),
            ActiveDaysThisWeek: sessions
                .Where(s => s.Date >= StartOfWeek(today) && s.Date <= today)
                .Select(s => s.Date)
                .Distinct()
                .Count(),
            TotalSets: entries.Sum(x => x.Entry.Actual.Sets ?? 0),
            TotalReps: entries.Sum(x => WorkoutMath.TotalReps(x.Entry)),
            TotalVolumeKg: entries.Sum(x => WorkoutMath.VolumeKg(x.Entry)),
            TotalDistanceKm: entries.Sum(x => x.Entry.Actual.DistanceKm ?? 0),
            TotalDurationMinutes: entries.Sum(x => x.Entry.Actual.DurationMinutes ?? 0),
            LastWorkout: last is null ? null : new LastWorkout(last.Id, last.Date, last.Name, last.Type),
            ByType: Enum.GetValues<RoutineType>()
                .Select(type => new TypeCount(type, sessions.Count(s => s.Type == type)))
                .ToList(),
            Weekly: WeeklyCounts(sessions, today),
            Exercises: ExerciseProgressList(entries));
    }

    public static DateOnly StartOfWeek(DateOnly date) =>
        date.AddDays(-(((int)date.DayOfWeek + 6) % 7)); // Monday = 0 … Sunday = 6

    private static List<WeekCount> WeeklyCounts(IEnumerable<WorkoutSession> sessions, DateOnly today)
    {
        var thisWeek = StartOfWeek(today);
        var counts = sessions
            .GroupBy(s => StartOfWeek(s.Date))
            .ToDictionary(g => g.Key, g => g.Count());

        return Enumerable.Range(0, Weeks)
            .Select(i => thisWeek.AddDays(-7 * (Weeks - 1 - i)))
            .Select(week => new WeekCount(week, counts.GetValueOrDefault(week)))
            .ToList();
    }

    /// <summary>Per exercise (matched by name, ignoring case and spaces at the ends): last and best.</summary>
    private static List<ExerciseProgress> ExerciseProgressList(List<(WorkoutSession Session, SessionEntry Entry)> entries) =>
        entries
            .GroupBy(x => x.Entry.Name.Trim(), StringComparer.OrdinalIgnoreCase)
            .Select(group =>
            {
                var ordered = group
                    .OrderByDescending(x => x.Session.Date)
                    .ThenByDescending(x => x.Session.CreatedAt)
                    .ToList();
                var latest = ordered[0];
                var weights = group.Where(x => x.Entry.Actual.WeightKg is not null).Select(x => x.Entry.Actual.WeightKg!.Value).ToList();

                return new ExerciseProgress(
                    Name: latest.Entry.Name.Trim(),
                    TimesLogged: group.Count(),
                    LastDate: latest.Session.Date,
                    LastSets: latest.Entry.Actual.Sets,
                    LastReps: latest.Entry.Actual.Reps,
                    LastWeightKg: latest.Entry.Actual.WeightKg,
                    BestWeightKg: weights.Count > 0 ? weights.Max() : null,
                    TotalVolumeKg: group.Sum(x => WorkoutMath.VolumeKg(x.Entry)),
                    LastDistanceKm: latest.Entry.Actual.DistanceKm,
                    LastDurationMinutes: latest.Entry.Actual.DurationMinutes);
            })
            .OrderByDescending(p => p.LastDate)
            .ThenBy(p => p.Name, StringComparer.OrdinalIgnoreCase)
            .Take(MaxExercises)
            .ToList();
}
