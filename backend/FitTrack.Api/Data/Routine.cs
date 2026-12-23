namespace FitTrack.Api.Data;

public enum RoutineType
{
    Gym,
    Yoga,
    Running,
    Other,
}

public class Routine
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid UserId { get; set; }
    public User? User { get; set; }

    public required string Name { get; set; }
    public RoutineType Type { get; set; }
    public string? Notes { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    /// <summary>Exercises in the order they should be done (see <see cref="RoutineItem.Position"/>).</summary>
    public List<RoutineItem> Items { get; set; } = [];
}

public class RoutineItem
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid RoutineId { get; set; }

    /// <summary>0-based order within the routine.</summary>
    public int Position { get; set; }

    public required string Name { get; set; }

    /// <summary>
    /// What to aim for. Which fields are used depends on the routine type
    /// (gym: sets/reps/weight, yoga: duration, running: distance/duration).
    /// Stored as a JSONB column.
    /// </summary>
    public ItemTarget Target { get; set; } = new();
}

public class ItemTarget
{
    public int? Sets { get; set; }
    public int? Reps { get; set; }
    public decimal? WeightKg { get; set; }
    public decimal? DurationMinutes { get; set; }
    public decimal? DistanceKm { get; set; }
}
