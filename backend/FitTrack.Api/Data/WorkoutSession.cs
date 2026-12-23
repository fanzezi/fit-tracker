namespace FitTrack.Api.Data;

/// <summary>
/// A workout you actually did on a given day. It can start from a routine, but keeps its own
/// copy of the name, type and exercises, so later edits to the routine (or deleting it)
/// never rewrite your history.
/// </summary>
public class WorkoutSession
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid UserId { get; set; }
    public User? User { get; set; }

    /// <summary>The routine it was started from, if any. Cleared if that routine is deleted.</summary>
    public Guid? RoutineId { get; set; }
    public Routine? Routine { get; set; }

    /// <summary>The program day this workout completed, if any. Cleared if that program is deleted.</summary>
    public Guid? ProgramDayId { get; set; }
    public ProgramDay? ProgramDay { get; set; }

    /// <summary>
    /// Which run through the program it counts for. Starting a program again creates a new
    /// enrollment, so old workouts no longer count as done for the new run.
    /// </summary>
    public Guid? EnrollmentId { get; set; }
    public ProgramEnrollment? Enrollment { get; set; }

    public required string Name { get; set; }
    public RoutineType Type { get; set; }

    /// <summary>The user's local calendar day.</summary>
    public DateOnly Date { get; set; }

    public string? Notes { get; set; }

    /// <summary>
    /// Started in focus mode and not finished yet. It doesn't count anywhere (stats, calendar,
    /// program progress) until it is finished. At most one per user.
    /// </summary>
    public bool InProgress { get; set; }

    /// <summary>Which exercise (position) focus mode shows, so it can be resumed on any device.</summary>
    public int CurrentEntry { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public List<SessionEntry> Entries { get; set; } = [];
}

/// <summary>One exercise as performed: what you actually did (sets, reps, weight, distance…).</summary>
public class SessionEntry
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid SessionId { get; set; }

    public int Position { get; set; }

    public required string Name { get; set; }

    /// <summary>
    /// Same shape as a routine target; here it holds the actual numbers. Stored as JSONB.
    /// For exercises logged set by set it is a summary of <see cref="Sets"/> (see WorkoutMath.Summarize).
    /// </summary>
    public ItemTarget Actual { get; set; } = new();

    /// <summary>Each set as logged in focus mode, in order. Empty for exercises logged as one line.</summary>
    public List<SetLog> Sets { get; set; } = [];

    /// <summary>What the routine or program day planned (focus mode shows it). Empty otherwise.</summary>
    public ItemTarget Plan { get; set; } = new();

    public bool Dropset { get; set; }

    /// <summary>Exercises of one workout with the same number are done as a superset.</summary>
    public int? SupersetGroup { get; set; }
}

/// <summary>One set: reps (and weight), or a duration for timed exercises.</summary>
public class SetLog
{
    public int? Reps { get; set; }
    public decimal? WeightKg { get; set; }
    public decimal? DurationMinutes { get; set; }
}
