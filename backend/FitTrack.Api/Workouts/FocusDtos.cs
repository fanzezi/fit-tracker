using FitTrack.Api.Data;
using FitTrack.Api.Routines;

namespace FitTrack.Api.Workouts;

// ---- Requests ----

/// <summary>Start focus mode from a day of the program you follow, or from one of your gym routines.</summary>
public record StartFocusRequest(Guid? ProgramDayId, Guid? RoutineId, DateOnly? Today);

public record SetDto(int? Reps, decimal? WeightKg, decimal? DurationMinutes)
{
    public static SetDto From(SetLog s) => new(s.Reps, s.WeightKg, s.DurationMinutes);
    public SetLog ToEntity() => new() { Reps = Reps, WeightKg = WeightKg, DurationMinutes = DurationMinutes };
}

public record FocusEntryUpdate(Guid Id, List<SetDto>? Sets);

/// <summary>The whole state of focus mode, saved after every logged set. Entries left out stay as they are.</summary>
public record SaveFocusRequest(int CurrentEntry, string? Notes, List<FocusEntryUpdate>? Entries);

public record FinishFocusRequest(DateOnly? Date);

// ---- Responses ----

/// <summary>A set from an earlier workout, for "Last time" and "Best".</summary>
public record SetHistory(DateOnly Date, SetDto Set);

public record FocusEntry(
    Guid Id,
    string Name,
    TargetDto Plan,
    bool Dropset,
    int? SupersetGroup,
    List<SetDto> Sets,
    SetHistory? Last,
    SetHistory? Best);

public record FocusWorkout(
    Guid Id,
    string Name,
    DateOnly Date,
    bool InProgress,
    int CurrentEntry,
    string? Notes,
    Guid? ProgramDayId,
    DateTimeOffset CreatedAt,
    List<FocusEntry> Entries);

/// <summary>The unfinished workout, for the "Ongoing workout" banner.</summary>
public record OngoingWorkout(
    Guid Id, string Name, DateTimeOffset StartedAt, int ExerciseCount, int ExercisesStarted, int CurrentEntry);
