using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FitTrack.Api.Mood;

public record SaveMoodRequest(int Score, string? Note);

public record MoodEntryResponse(DateOnly Date, int Score, string? Note, DateTimeOffset UpdatedAt)
{
    public static MoodEntryResponse From(MoodEntry m) => new(m.Date, m.Score, m.Note, m.UpdatedAt);
}

/// <summary>
/// Daily mood, addressed by calendar day: /api/mood/2026-12-17.
/// The browser sends its own local date, so "today" matches what the user sees.
/// </summary>
public static class MoodEndpoints
{
    public static RouteGroupBuilder MapMoodEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/mood").RequireAuthorization();

        // GET /api/mood?from=2026-12-01&to=2026-12-31 (both inclusive, newest first).
        // Without parameters: the last 30 days.
        group.MapGet("/", async (DateOnly? from, DateOnly? to, HttpContext http, AppDbContext db) =>
        {
            var end = to ?? LatestAllowedDate();
            var start = from ?? end.AddDays(-29);

            if (start > end)
            {
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["from"] = ["'from' must be on or before 'to'."],
                });
            }
            if (end.DayNumber - start.DayNumber + 1 > MoodLimits.MaxRangeDays)
            {
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["from"] = [$"A range can be at most {MoodLimits.MaxRangeDays} days."],
                });
            }

            var userId = CurrentUserId(http);
            var entries = await db.MoodEntries
                .Where(m => m.UserId == userId && m.Date >= start && m.Date <= end)
                .OrderByDescending(m => m.Date)
                .Select(m => new MoodEntryResponse(m.Date, m.Score, m.Note, m.UpdatedAt))
                .ToListAsync();
            return Results.Ok(entries);
        });

        group.MapGet("/{date}", async (DateOnly date, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var entry = await db.MoodEntries.SingleOrDefaultAsync(m => m.UserId == userId && m.Date == date);
            return entry is null ? Results.NotFound() : Results.Ok(MoodEntryResponse.From(entry));
        });

        // PUT = "set my mood for this day": creates (201) or replaces (200).
        group.MapPut("/{date}", async (DateOnly date, SaveMoodRequest request, HttpContext http, AppDbContext db) =>
        {
            var errors = Validate(date, request);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            var userId = CurrentUserId(http);
            var note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();

            // Two requests for the same new day can race (e.g. two open tabs). The unique index
            // stops a duplicate; on that conflict we simply retry once, which then updates.
            for (var attempt = 0; ; attempt++)
            {
                var entry = await db.MoodEntries.SingleOrDefaultAsync(m => m.UserId == userId && m.Date == date);
                var created = entry is null;
                if (entry is null)
                {
                    entry = new MoodEntry { UserId = userId, Date = date };
                    db.MoodEntries.Add(entry);
                }

                entry.Score = request.Score;
                entry.Note = note;
                entry.UpdatedAt = DateTimeOffset.UtcNow;

                try
                {
                    await db.SaveChangesAsync();
                    var body = MoodEntryResponse.From(entry);
                    return created ? Results.Created($"/api/mood/{date:yyyy-MM-dd}", body) : Results.Ok(body);
                }
                catch (DbUpdateException ex) when (
                    attempt == 0 && ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
                {
                    db.ChangeTracker.Clear();
                }
            }
        });

        group.MapDelete("/{date}", async (DateOnly date, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var deleted = await db.MoodEntries
                .Where(m => m.UserId == userId && m.Date == date)
                .ExecuteDeleteAsync();
            return deleted == 0 ? Results.NotFound() : Results.NoContent();
        });

        return group;
    }

    /// <summary>
    /// The server runs on UTC but users don't: someone in New Zealand is already a day ahead.
    /// So allow up to one day past the UTC date, and nothing further in the future.
    /// </summary>
    private static DateOnly LatestAllowedDate() => DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1);

    private static Dictionary<string, string[]> Validate(DateOnly date, SaveMoodRequest request)
    {
        var errors = new Dictionary<string, string[]>();

        if (date > LatestAllowedDate())
        {
            errors["date"] = ["You can't log a mood for a future day."];
        }
        else if (date < MoodLimits.EarliestDate)
        {
            errors["date"] = ["That date is too far in the past."];
        }

        if (request.Score is < MoodLimits.MinScore or > MoodLimits.MaxScore)
        {
            errors["score"] = [$"Pick a mood from {MoodLimits.MinScore} to {MoodLimits.MaxScore}."];
        }

        if (request.Note?.Trim().Length > MoodLimits.NoteMaxLength)
        {
            errors["note"] = [$"Note can be at most {MoodLimits.NoteMaxLength} characters."];
        }

        return errors;
    }

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
}
