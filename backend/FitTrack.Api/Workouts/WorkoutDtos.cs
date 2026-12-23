using FitTrack.Api.Data;
using FitTrack.Api.Records;
using FitTrack.Api.Routines;

namespace FitTrack.Api.Workouts;

// ---- Requests ----

/// <summary>One exercise as performed. "Actual" uses the same fields as a routine target.</summary>
public record SaveWorkoutItem(string? Name, TargetDto? Actual);

public record SaveWorkoutRequest(
    DateOnly Date,
    Guid? RoutineId,
    string? Name,
    RoutineType Type,
    string? Notes,
    List<SaveWorkoutItem>? Items,
    // The day of the program you follow that this workout completes, if any.
    Guid? ProgramDayId = null);

// ---- Responses ----

public record WorkoutSummary(
    Guid Id,
    DateOnly Date,
    string Name,
    RoutineType Type,
    Guid? RoutineId,
    int ExerciseCount,
    decimal VolumeKg,
    decimal DistanceKm,
    decimal DurationMinutes)
{
    public static WorkoutSummary From(WorkoutSession s) => new(
        s.Id,
        s.Date,
        s.Name,
        s.Type,
        s.RoutineId,
        s.Entries.Count,
        s.Entries.Sum(WorkoutMath.VolumeKg),
        s.Entries.Sum(e => e.Actual.DistanceKm ?? 0),
        s.Entries.Sum(e => e.Actual.DurationMinutes ?? 0));
}

public record WorkoutItemResponse(Guid Id, string Name, TargetDto Actual);

public record WorkoutDetail(
    Guid Id,
    DateOnly Date,
    string Name,
    RoutineType Type,
    Guid? RoutineId,
    string? Notes,
    List<WorkoutItemResponse> Items,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    Guid? ProgramDayId,
    // Logged set by set (focus mode): edit it there, not in the form.
    bool PerSet,
    bool InProgress,
    // Personal records this workout set (beating your earlier best).
    List<NewRecord> Records)
{
    public static WorkoutDetail From(WorkoutSession s, List<NewRecord>? records = null) => new(
        s.Id,
        s.Date,
        s.Name,
        s.Type,
        s.RoutineId,
        s.Notes,
        s.Entries.OrderBy(e => e.Position)
            .Select(e => new WorkoutItemResponse(e.Id, e.Name, TargetDto.From(e.Actual)))
            .ToList(),
        s.CreatedAt,
        s.UpdatedAt,
        s.ProgramDayId,
        s.Entries.Any(e => e.Sets.Count > 0),
        s.InProgress,
        records ?? []);
}

/// <summary>Small numeric helpers shared by summaries and stats.</summary>
public static class WorkoutMath
{
    /// <summary>
    /// An exercise as a list of sets. Logged set by set: the sets themselves. Logged as one line
    /// ("4 × 8 × 60 kg"): that many identical sets (a missing set count counts as one).
    /// </summary>
    public static IReadOnlyList<SetLog> SetsOf(SessionEntry e)
    {
        if (e.Sets.Count > 0) return e.Sets;
        var a = e.Actual;
        if (a.Reps is null && a.WeightKg is null)
            return a.DurationMinutes is null ? [] : [new SetLog { DurationMinutes = a.DurationMinutes }];
        return Enumerable.Range(0, a.Sets ?? 1)
            .Select(_ => new SetLog { Reps = a.Reps, WeightKg = a.WeightKg })
            .ToList();
    }

    /// <summary>Weight moved: reps × kg, summed over the sets.</summary>
    public static decimal VolumeKg(SessionEntry e) =>
        SetsOf(e).Sum(s => s.Reps is { } reps && s.WeightKg is { } kg ? reps * kg : 0);

    /// <summary>Total reps across all sets.</summary>
    public static int TotalReps(SessionEntry e) => SetsOf(e).Sum(s => s.Reps ?? 0);

    /// <summary>
    /// The one-line summary of sets logged one by one, so lists and older screens can show them:
    /// the number of sets, the reps (when every set had the same), the heaviest weight, and
    /// the total time.
    /// </summary>
    public static ItemTarget Summarize(IReadOnlyList<SetLog> sets)
    {
        if (sets.Count == 0) return new ItemTarget();
        var reps = sets.Select(s => s.Reps).Distinct().ToList();
        var weights = sets.Where(s => s.WeightKg is not null).Select(s => s.WeightKg!.Value).ToList();
        var minutes = sets.Where(s => s.DurationMinutes is not null).Sum(s => s.DurationMinutes!.Value);
        return new ItemTarget
        {
            Sets = sets.Any(s => s.Reps is not null) ? sets.Count(s => s.Reps is not null) : null,
            Reps = reps.Count == 1 ? reps[0] : null,
            WeightKg = weights.Count > 0 ? weights.Max() : null,
            DurationMinutes = minutes > 0 ? minutes : null,
        };
    }

    /// <summary>"Best" set: heaviest weight, then most reps (or longest time for timed exercises).</summary>
    public static SetLog? BestSet(IEnumerable<SetLog> sets) => sets
        .OrderByDescending(s => s.WeightKg ?? -1)
        .ThenByDescending(s => s.Reps ?? 0)
        .ThenByDescending(s => s.DurationMinutes ?? 0)
        .FirstOrDefault();
}