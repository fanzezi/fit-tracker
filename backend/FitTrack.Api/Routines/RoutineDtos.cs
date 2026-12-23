using FitTrack.Api.Data;

namespace FitTrack.Api.Routines;

public record TargetDto(
    int? Sets = null,
    int? Reps = null,
    decimal? WeightKg = null,
    decimal? DurationMinutes = null,
    decimal? DistanceKm = null)
{
    public static TargetDto From(ItemTarget t) => new(t.Sets, t.Reps, t.WeightKg, t.DurationMinutes, t.DistanceKm);

    public ItemTarget ToEntity() => new()
    {
        Sets = Sets,
        Reps = Reps,
        WeightKg = WeightKg,
        DurationMinutes = DurationMinutes,
        DistanceKm = DistanceKm,
    };
}

// ---- Requests ----

public record SaveRoutineItem(string? Name, TargetDto? Target);

/// <summary>Used for both create (POST) and update (PUT). Items replace the existing list.</summary>
public record SaveRoutineRequest(string? Name, RoutineType Type, string? Notes, List<SaveRoutineItem>? Items);

// ---- Responses ----

public record RoutineSummary(Guid Id, string Name, RoutineType Type, int ItemCount, DateTimeOffset UpdatedAt);

public record RoutineItemResponse(Guid Id, string Name, TargetDto Target);

public record RoutineDetail(
    Guid Id,
    string Name,
    RoutineType Type,
    string? Notes,
    List<RoutineItemResponse> Items,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt)
{
    public static RoutineDetail From(Routine r) => new(
        r.Id,
        r.Name,
        r.Type,
        r.Notes,
        r.Items.OrderBy(i => i.Position)
            .Select(i => new RoutineItemResponse(i.Id, i.Name, TargetDto.From(i.Target)))
            .ToList(),
        r.CreatedAt,
        r.UpdatedAt);
}
