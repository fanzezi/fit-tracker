using System.Text.Json.Serialization;

namespace FitTrack.Api.Data;

/// <summary>What can be measured. Weight in kg, body fat in %, the rest are circumferences in cm.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<MeasurementKind>))]
public enum MeasurementKind { Weight, BodyFat, Waist, Chest, Hips, Arms, Thighs }

/// <summary>One number on one day, e.g. weight 72.4 kg on 2026-12-20. One per kind per day.</summary>
public class BodyMeasurement
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid UserId { get; set; }
    public User? User { get; set; }

    public DateOnly Date { get; set; }
    public MeasurementKind Kind { get; set; }
    public decimal Value { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public static class MeasurementLimits
{
    public static readonly DateOnly EarliestDate = new(1900, 1, 1);

    /// <summary>Allowed range per kind, in kg, % or cm.</summary>
    public static (decimal Min, decimal Max) Range(MeasurementKind kind) => kind switch
    {
        MeasurementKind.Weight => (20, 400),
        MeasurementKind.BodyFat => (2, 75),
        _ => (10, 250),
    };
}
