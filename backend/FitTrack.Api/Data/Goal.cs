namespace FitTrack.Api.Data;

/// <summary>What a weekly goal counts.</summary>
public enum GoalMetric { Days, Workouts, DistanceKm, Minutes }

/// <summary>
/// A personal goal that starts over every Monday, such as "train 4 days a week" or "run 15 km a week".
/// Only the goal is stored; progress is worked out from the logged workouts (see GoalProgress).
/// </summary>
public class Goal
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid UserId { get; set; }
    public User? User { get; set; }

    public GoalMetric Metric { get; set; }

    /// <summary>Only count workouts of this type; null counts all of them.</summary>
    public RoutineType? Type { get; set; }

    /// <summary>How much per week, in the metric's unit.</summary>
    public decimal Target { get; set; }

    /// <summary>The user's local day when the goal was made.</summary>
    public DateOnly StartDate { get; set; }

    /// <summary>Last day the goal runs, or null for no end.</summary>
    public DateOnly? EndDate { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
