using FitTrack.Api.Data;
using FitTrack.Api.Workouts;

namespace FitTrack.Api.Records;

/// <summary>The kinds of personal record. For <see cref="FastestPace"/> lower is better; for the rest, higher.</summary>
public enum RecordKind
{
    /// <summary>Heaviest weight in one set (kg).</summary>
    HeaviestWeight,
    /// <summary>Estimated one-rep max from a set of 1–12 reps (kg, Epley formula).</summary>
    OneRepMax,
    /// <summary>Most weight moved in one workout: reps × kg over all sets.</summary>
    MostVolume,
    /// <summary>Most reps in one set without weight (push-ups, pull-ups…).</summary>
    MostReps,
    /// <summary>Longest distance in one workout (km).</summary>
    LongestDistance,
    /// <summary>Fastest pace over at least 1 km (minutes per km).</summary>
    FastestPace,
    /// <summary>Longest time on an exercise without distance (minutes), such as yoga or a cross trainer.</summary>
    LongestDuration,
}

/// <summary>A record set in one workout, and the best it beat.</summary>
public record NewRecord(string Exercise, RecordKind Kind, decimal Value, decimal Previous);

/// <summary>Your best for one kind, and the workout where you set it.</summary>
public record PersonalRecord(RecordKind Kind, decimal Value, DateOnly Date, Guid WorkoutId, string WorkoutName, decimal? Previous);

public record ExerciseRecords(string Exercise, DateOnly LatestDate, List<PersonalRecord> Records);

/// <summary>
/// Works out personal records from the finished workouts, in the order they were done (date, then
/// when they were logged). Nothing is stored, so editing or deleting a workout keeps them right.
/// Exercises match by name, ignoring case and spaces at the ends, like the dashboard.
/// The first time you do something is not celebrated: there was nothing to beat yet.
/// </summary>
public static class PersonalRecords
{
    /// <summary>Epley gets unreliable above about 12 reps.</summary>
    private const int MaxRepsForOneRepMax = 12;
    private const decimal MinPaceDistanceKm = 1;

    public static bool LowerIsBetter(RecordKind kind) => kind == RecordKind.FastestPace;

    /// <summary>Every improvement, oldest first, including the first value ever (Previous is then null).</summary>
    public static List<(WorkoutSession Session, string Exercise, RecordKind Kind, decimal Value, decimal? Previous)> Improvements(
        IEnumerable<WorkoutSession> sessions)
    {
        var finished = sessions.Where(s => !s.InProgress).OrderBy(s => s.Date).ThenBy(s => s.CreatedAt).ToList();
        // Reps without weight only count for bodyweight exercises: a bench press once logged
        // without its weight shouldn't get a "most reps" record.
        var weightedExercises = WeightedExercises(finished);
        var best = new Dictionary<(string, RecordKind), decimal>();
        var result = new List<(WorkoutSession, string, RecordKind, decimal, decimal?)>();

        foreach (var session in finished)
        {
            // One exercise can appear twice in a workout: its best counts once.
            foreach (var exercise in session.Entries.OrderBy(e => e.Position).GroupBy(e => Key(e.Name)))
            {
                var name = exercise.First().Name.Trim();
                foreach (var (kind, value) in BestOf(exercise))
                {
                    if (kind == RecordKind.MostReps && weightedExercises.Contains(exercise.Key))
                    {
                        continue;
                    }
                    var known = best.TryGetValue((exercise.Key, kind), out var previous);
                    if (known && !(LowerIsBetter(kind) ? value < previous : value > previous))
                    {
                        continue;
                    }
                    best[(exercise.Key, kind)] = value;
                    result.Add((session, name, kind, value, known ? previous : null));
                }
            }
        }
        return result;
    }

    /// <summary>Records this workout set, at the time it was done.</summary>
    public static List<NewRecord> SetIn(Guid workoutId, IEnumerable<WorkoutSession> sessions) =>
        Improvements(sessions)
            .Where(x => x.Session.Id == workoutId && x.Previous is not null)
            .Select(x => new NewRecord(x.Exercise, x.Kind, x.Value, x.Previous!.Value))
            .ToList();

    /// <summary>Current bests per exercise, the exercise with the latest record first.</summary>
    public static List<ExerciseRecords> Current(IEnumerable<WorkoutSession> sessions) =>
        Improvements(sessions)
            .GroupBy(x => Key(x.Exercise))
            .Select(exercise =>
            {
                var records = exercise
                    .GroupBy(x => x.Kind)
                    .Select(g => g.Last())
                    .OrderBy(x => x.Kind)
                    .Select(x => new PersonalRecord(x.Kind, x.Value, x.Session.Date, x.Session.Id, x.Session.Name, x.Previous))
                    .ToList();
                return new ExerciseRecords(exercise.Last().Exercise, records.Max(r => r.Date), records);
            })
            .OrderByDescending(e => e.LatestDate)
            .ThenBy(e => e.Exercise, StringComparer.OrdinalIgnoreCase)
            .ToList();

    public static decimal OneRepMax(decimal kg, int reps) =>
        reps == 1 ? kg : Math.Round(kg * (1 + reps / 30m), 1);

    /// <summary>How exercises are matched: by name, ignoring case and spaces at the ends.</summary>
    public static string Key(string name) => name.Trim().ToLowerInvariant();

    /// <summary>Exercises (by <see cref="Key"/>) ever logged with a weight.</summary>
    public static HashSet<string> WeightedExercises(IEnumerable<WorkoutSession> sessions) => sessions
        .SelectMany(s => s.Entries)
        .Where(e => WorkoutMath.SetsOf(e).Any(set => set.WeightKg > 0))
        .Select(e => Key(e.Name))
        .ToHashSet();

    /// <summary>The best of each kind in these entries (one exercise in one workout).</summary>
    public static IEnumerable<(RecordKind Kind, decimal Value)> BestOf(IEnumerable<SessionEntry> entries)
    {
        var values = entries.SelectMany(Measure).ToList();
        return values
            .GroupBy(v => v.Kind)
            .Select(g => (g.Key, LowerIsBetter(g.Key) ? g.Min(v => v.Value) : g.Max(v => v.Value)));
    }

    private static IEnumerable<(RecordKind Kind, decimal Value)> Measure(SessionEntry entry)
    {
        var sets = WorkoutMath.SetsOf(entry);
        var weighted = sets.Where(s => s.WeightKg > 0 && s.Reps > 0).ToList();

        if (weighted.Count > 0)
        {
            yield return (RecordKind.HeaviestWeight, weighted.Max(s => s.WeightKg!.Value));
            yield return (RecordKind.MostVolume, WorkoutMath.VolumeKg(entry));
            var oneRep = weighted.Where(s => s.Reps <= MaxRepsForOneRepMax).ToList();
            if (oneRep.Count > 0)
            {
                yield return (RecordKind.OneRepMax, oneRep.Max(s => OneRepMax(s.WeightKg!.Value, s.Reps!.Value)));
            }
        }

        var bodyweight = sets.Where(s => s.WeightKg is null or 0 && s.Reps > 0).ToList();
        if (bodyweight.Count > 0 && weighted.Count == 0)
        {
            yield return (RecordKind.MostReps, bodyweight.Max(s => s.Reps!.Value));
        }

        var km = entry.Actual.DistanceKm;
        var minutes = entry.Actual.DurationMinutes;
        if (km > 0)
        {
            yield return (RecordKind.LongestDistance, km.Value);
            if (km >= MinPaceDistanceKm && minutes > 0)
            {
                yield return (RecordKind.FastestPace, Math.Round(minutes.Value / km.Value, 2));
            }
        }
        else if (minutes > 0)
        {
            yield return (RecordKind.LongestDuration, minutes.Value);
        }
    }
}
