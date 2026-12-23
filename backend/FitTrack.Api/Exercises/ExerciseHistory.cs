using FitTrack.Api.Data;
using FitTrack.Api.Records;
using FitTrack.Api.Routines;
using FitTrack.Api.Workouts;

namespace FitTrack.Api.Exercises;

/// <summary>One exercise you have logged, for the list of all exercises.</summary>
public record ExerciseSummary(string Name, RoutineType Type, int TimesLogged, DateOnly FirstDate, DateOnly LastDate);

/// <summary>An exercise as done in one workout: one line ("4 × 8 · 60 kg") or set by set.</summary>
public record ExercisePart(TargetDto Actual, List<SetDto> Sets);

/// <summary>An exercise in one workout: what you did, its best numbers, and the records it set.</summary>
public record ExerciseSession(
    Guid WorkoutId,
    string WorkoutName,
    DateOnly Date,
    RoutineType Type,
    List<ExercisePart> Parts,
    Dictionary<RecordKind, decimal> Values,
    List<RecordKind> NewRecords);

/// <summary>Everything about one exercise. Sessions newest first.</summary>
public record ExerciseHistoryResponse(string Name, List<PersonalRecord> Records, List<ExerciseSession> Sessions);

/// <summary>
/// The exercises you have logged and the history of each, from finished workouts. Pure, like
/// <see cref="PersonalRecords"/>, whose matching and numbers it shares, so the pages agree.
/// </summary>
public static class ExerciseHistory
{
    /// <summary>All exercises, the one done most recently first.</summary>
    public static List<ExerciseSummary> List(IEnumerable<WorkoutSession> sessions) =>
        Occurrences(sessions)
            .GroupBy(x => PersonalRecords.Key(x.Entry.Name))
            .Select(g =>
            {
                var latest = g.MaxBy(x => (x.Session.Date, x.Session.CreatedAt));
                return new ExerciseSummary(
                    latest.Entry.Name.Trim(),
                    latest.Session.Type,
                    g.Select(x => x.Session.Id).Distinct().Count(),
                    g.Min(x => x.Session.Date),
                    latest.Session.Date);
            })
            .OrderByDescending(e => e.LastDate)
            .ThenBy(e => e.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

    /// <summary>One exercise's history, or null when it was never logged.</summary>
    public static ExerciseHistoryResponse? For(string name, IReadOnlyCollection<WorkoutSession> sessions)
    {
        var key = PersonalRecords.Key(name);
        var mine = Occurrences(sessions).Where(x => PersonalRecords.Key(x.Entry.Name) == key).ToList();
        if (mine.Count == 0)
        {
            return null;
        }

        var weighted = PersonalRecords.WeightedExercises(sessions).Contains(key);
        var newRecords = PersonalRecords.Improvements(sessions)
            .Where(x => x.Previous is not null && PersonalRecords.Key(x.Exercise) == key)
            .ToLookup(x => x.Session.Id, x => x.Kind);
        var current = PersonalRecords.Current(sessions).SingleOrDefault(e => PersonalRecords.Key(e.Exercise) == key);

        var history = mine
            .GroupBy(x => x.Session)
            .OrderByDescending(g => g.Key.Date)
            .ThenByDescending(g => g.Key.CreatedAt)
            .Select(g => new ExerciseSession(
                g.Key.Id,
                g.Key.Name,
                g.Key.Date,
                g.Key.Type,
                g.OrderBy(x => x.Entry.Position)
                    .Select(x => new ExercisePart(
                        TargetDto.From(x.Entry.Actual),
                        x.Entry.Sets.Select(s => new SetDto(s.Reps, s.WeightKg, s.DurationMinutes)).ToList()))
                    .ToList(),
                PersonalRecords.BestOf(g.Select(x => x.Entry))
                    .Where(v => !(weighted && v.Kind == RecordKind.MostReps))
                    .ToDictionary(v => v.Kind, v => v.Value),
                newRecords[g.Key.Id].ToList()))
            .ToList();

        var latestName = mine.MaxBy(x => (x.Session.Date, x.Session.CreatedAt)).Entry.Name.Trim();
        return new ExerciseHistoryResponse(latestName, current?.Records ?? [], history);
    }

    private static IEnumerable<(WorkoutSession Session, SessionEntry Entry)> Occurrences(IEnumerable<WorkoutSession> sessions) =>
        sessions.Where(s => !s.InProgress).SelectMany(s => s.Entries.Select(e => (s, e)));
}
