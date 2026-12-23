namespace FitTrack.Api.Data;

/// <summary>
/// A multi-day plan such as "Shape &amp; Tone": numbered days (gaps are rest days), each with
/// exercises. Built-in programs have no owner and are visible to everyone; imported ones belong
/// to the user who uploaded them. (Named TrainingProgram so it doesn't clash with Program.cs.)
/// </summary>
public class TrainingProgram
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    /// <summary>Null for built-in programs.</summary>
    public Guid? OwnerId { get; set; }
    public User? Owner { get; set; }

    /// <summary>Stable key of a built-in program (e.g. "shape-and-tone"), so seeding runs once.</summary>
    public string? BuiltInKey { get; set; }

    public required string Name { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public List<ProgramDay> Days { get; set; } = [];
}

/// <summary>One training day, e.g. "Day 12 - Legs".</summary>
public class ProgramDay
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid ProgramId { get; set; }

    /// <summary>Order within the program (0, 1, 2…). "Next in line" follows this.</summary>
    public int Position { get; set; }

    /// <summary>The day number as written in the plan ("Day 12"). Gaps in the numbers are rest days.</summary>
    public int DayNumber { get; set; }

    public required string Name { get; set; }

    public List<ProgramItem> Items { get; set; } = [];
}

/// <summary>A planned exercise: sets × reps, or a duration for cardio.</summary>
public class ProgramItem
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid DayId { get; set; }

    public int Position { get; set; }

    public required string Name { get; set; }

    public int? Sets { get; set; }
    public int? Reps { get; set; }
    public decimal? DurationMinutes { get; set; }

    /// <summary>Last set is a drop set (reps until failure while lowering the weight).</summary>
    public bool Dropset { get; set; }

    /// <summary>Exercises in the same day with the same number are done as a superset. Null: on its own.</summary>
    public int? SupersetGroup { get; set; }
}

/// <summary>
/// The program a user is following right now (at most one). Progress is the set of logged
/// workouts that point at this enrollment; starting over creates a new enrollment.
/// </summary>
public class ProgramEnrollment
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid UserId { get; set; }
    public User? User { get; set; }

    public Guid ProgramId { get; set; }
    public TrainingProgram? Program { get; set; }

    public DateTimeOffset StartedAt { get; set; } = DateTimeOffset.UtcNow;
}

public static class ProgramLimits
{
    public const int NameMaxLength = 100;
    public const int MaxDays = 200;
    public const int MaxItemsPerDay = RoutineLimits.MaxItems;
    public const int MaxCsvLength = 256 * 1024;
}
