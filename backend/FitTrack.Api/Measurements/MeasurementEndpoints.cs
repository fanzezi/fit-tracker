using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Measurements;

/// <summary>Several numbers for one day, e.g. { "date": "2026-12-22", "values": { "Weight": 72.4, "Waist": 81 } }.</summary>
public record SaveMeasurementsRequest(DateOnly Date, Dictionary<MeasurementKind, decimal>? Values);

public record MeasurementResponse(Guid Id, DateOnly Date, MeasurementKind Kind, decimal Value)
{
    public static MeasurementResponse From(BodyMeasurement m) => new(m.Id, m.Date, m.Kind, m.Value);
}

/// <summary>Body measurements (/api/measurements), stored in kg, % and cm.</summary>
public static class MeasurementEndpoints
{
    public static void MapMeasurementEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/measurements").RequireAuthorization();

        // Every measurement, newest first. Small enough to send whole (one row per number per day).
        group.MapGet("/", async (HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            return await db.BodyMeasurements.AsNoTracking()
                .Where(m => m.UserId == userId)
                .OrderByDescending(m => m.Date).ThenBy(m => m.Kind)
                .Select(m => new MeasurementResponse(m.Id, m.Date, m.Kind, m.Value))
                .ToListAsync();
        });

        // Logging a kind again on the same day replaces that day's number.
        group.MapPost("/", async (SaveMeasurementsRequest request, HttpContext http, AppDbContext db) =>
        {
            var errors = Validate(request);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            var userId = CurrentUserId(http);
            var kinds = request.Values!.Keys.ToList();
            var existing = await db.BodyMeasurements
                .Where(m => m.UserId == userId && m.Date == request.Date && kinds.Contains(m.Kind))
                .ToDictionaryAsync(m => m.Kind);

            var saved = new List<BodyMeasurement>();
            foreach (var (kind, value) in request.Values!)
            {
                if (!existing.TryGetValue(kind, out var row))
                {
                    row = new BodyMeasurement { UserId = userId, Date = request.Date, Kind = kind };
                    db.BodyMeasurements.Add(row);
                }
                row.Value = Math.Round(value, 2, MidpointRounding.AwayFromZero);
                saved.Add(row);
            }
            await db.SaveChangesAsync();
            return Results.Ok(saved.OrderBy(m => m.Kind).Select(MeasurementResponse.From).ToList());
        });

        group.MapDelete("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var deleted = await db.BodyMeasurements.Where(m => m.Id == id && m.UserId == userId).ExecuteDeleteAsync();
            return deleted == 0 ? Results.NotFound() : Results.NoContent();
        });
    }

    private static Dictionary<string, string[]> Validate(SaveMeasurementsRequest r)
    {
        var errors = new Dictionary<string, string[]>();
        if (r.Date > DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1))
        {
            errors["date"] = ["You can't log a measurement for a future day."];
        }
        else if (r.Date < MeasurementLimits.EarliestDate)
        {
            errors["date"] = ["That date is too far in the past."];
        }

        if (r.Values is null || r.Values.Count == 0)
        {
            errors["values"] = ["Fill in at least one measurement."];
            return errors;
        }

        foreach (var (kind, value) in r.Values)
        {
            if (!Enum.IsDefined(kind))
            {
                errors["values"] = ["Unknown measurement."];
                continue;
            }
            var (min, max) = MeasurementLimits.Range(kind);
            if (value < min || value > max)
            {
                var unit = kind switch { MeasurementKind.Weight => " kg", MeasurementKind.BodyFat => " %", _ => " cm" };
                errors[$"values.{kind}"] = [$"Must be between {min}{unit} and {max}{unit}."];
            }
        }
        return errors;
    }

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
}
