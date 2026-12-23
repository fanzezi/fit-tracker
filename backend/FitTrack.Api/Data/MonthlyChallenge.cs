using System.Text.Json.Serialization;

namespace FitTrack.Api.Data;

/// <summary>What a monthly challenge counts.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<ChallengeMetric>))]
public enum ChallengeMetric { Workouts, ActiveDays, DistanceKm, Minutes, VolumeKg, MoodDays }

/// <summary>
/// The challenge a user picked for one month, such as "12 workouts in December".
/// Only the pick is stored; progress is worked out from workouts and mood check-ins (see Challenges).
/// </summary>
public class MonthlyChallenge
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid UserId { get; set; }
    public User? User { get; set; }

    /// <summary>The first day of the month.</summary>
    public DateOnly Month { get; set; }

    public ChallengeMetric Metric { get; set; }

    /// <summary>How much in the month, in the metric's unit (km, minutes, kg).</summary>
    public decimal Target { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
