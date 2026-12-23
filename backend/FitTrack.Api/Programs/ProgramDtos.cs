using FitTrack.Api.Data;

namespace FitTrack.Api.Programs;

// ---- Requests ----

/// <summary>A CSV file read in the browser and sent as text.</summary>
public record ImportProgramRequest(string? FileName, string? Content);

// ---- Responses ----

public record ProgramSummary(Guid Id, string Name, bool BuiltIn, int DayCount, int ExerciseCount, bool IsActive);

public record ProgramItemDto(
    Guid Id, string Name, int? Sets, int? Reps, decimal? DurationMinutes, bool Dropset, int? SupersetGroup)
{
    public static ProgramItemDto From(ProgramItem i) =>
        new(i.Id, i.Name, i.Sets, i.Reps, i.DurationMinutes, i.Dropset, i.SupersetGroup);
}

/// <summary><see cref="Done"/> is only ever true for the program you are following.</summary>
public record ProgramDayDto(Guid Id, int Position, int DayNumber, string Name, List<ProgramItemDto> Items, bool Done)
{
    public static ProgramDayDto From(ProgramDay d, bool done = false) => new(
        d.Id,
        d.Position,
        d.DayNumber,
        d.Name,
        d.Items.OrderBy(i => i.Position).Select(ProgramItemDto.From).ToList(),
        done);
}

public record ProgramDetail(
    Guid Id, string Name, bool BuiltIn, bool CanDelete, bool IsActive, int CompletedDays, List<ProgramDayDto> Days);

/// <summary>The program you follow: progress and the next day in line (null once all days are done).</summary>
public record ActiveProgram(
    Guid ProgramId, string Name, DateTimeOffset StartedAt, int CompletedDays, int TotalDays, ProgramDayDto? NextDay);

/// <summary>One day with the program it belongs to: what the workout logger needs.</summary>
public record ProgramDayContext(Guid ProgramId, string ProgramName, int TotalDays, ProgramDayDto Day);
