using System.Text.Json;
using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using FitTrack.Api.Measurements;
using FitTrack.Api.Mood;
using FitTrack.Api.Records;
using FitTrack.Api.Routines;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FitTrack.Api.Profile;

public record SaveProfileRequest(
    string? DisplayName, decimal? HeightCm, DateOnly? BirthDate, WeightUnit WeightUnit, DistanceUnit DistanceUnit);

public record ExportedExercise(string Name, TargetDto Actual, List<SetLog> Sets);
public record ExportedWorkout(DateOnly Date, string Name, RoutineType Type, string? Notes, List<ExportedExercise> Exercises);
public record ExportedGoal(GoalMetric Metric, RoutineType? Type, decimal Target, DateOnly StartDate, DateOnly? EndDate);

/// <summary>Everything a user has in FitTrack, as one JSON file ("Download my data").</summary>
public record DataExport(
    DateTimeOffset ExportedAt,
    MeResponse Profile,
    List<ExportedWorkout> Workouts,
    List<RoutineDetail> Routines,
    List<MoodEntryResponse> Mood,
    List<ExportedGoal> Goals,
    List<MeasurementResponse> Measurements);

/// <summary>
/// The profile page (/api/profile): name, details and units, the photo, all-time stats and the data export.
/// Reading the profile itself is GET /api/auth/me.
/// </summary>
public static class ProfileEndpoints
{
    private static readonly Dictionary<string, Func<byte[], bool>> PhotoTypes = new()
    {
        ["image/jpeg"] = b => b is [0xFF, 0xD8, 0xFF, ..],
        ["image/png"] = b => b is [0x89, 0x50, 0x4E, 0x47, ..],
        ["image/webp"] = b => b.Length > 12 && b[..4].SequenceEqual("RIFF"u8.ToArray()) && b[8..12].SequenceEqual("WEBP"u8.ToArray()),
    };

    public static void MapProfileEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/profile").RequireAuthorization();

        group.MapPut("/", async (SaveProfileRequest request, HttpContext http, AppDbContext db) =>
        {
            var errors = Validate(request);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            var user = await CurrentUser(http, db);
            user.DisplayName = request.DisplayName!.Trim();
            user.HeightCm = request.HeightCm is { } h ? Math.Round(h, 1, MidpointRounding.AwayFromZero) : null;
            user.BirthDate = request.BirthDate;
            user.WeightUnit = request.WeightUnit;
            user.DistanceUnit = request.DistanceUnit;
            await db.SaveChangesAsync();
            return Results.Ok(AuthEndpoints.ToMe(user));
        });

        // The body is the image itself (Content-Type image/jpeg, png or webp), already cropped and shrunk.
        group.MapPut("/photo", async (HttpContext http, AppDbContext db) =>
        {
            var contentType = http.Request.ContentType?.Split(';')[0].Trim().ToLowerInvariant() ?? "";
            if (!PhotoTypes.TryGetValue(contentType, out var looksRight))
            {
                return PhotoError("Use a JPEG, PNG or WebP picture.");
            }

            using var buffer = new MemoryStream();
            var chunk = new byte[16 * 1024];
            int read;
            while ((read = await http.Request.Body.ReadAsync(chunk)) > 0)
            {
                buffer.Write(chunk, 0, read);
                if (buffer.Length > UserLimits.PhotoMaxBytes)
                {
                    return PhotoError($"The picture can be at most {UserLimits.PhotoMaxBytes / 1024} KB.");
                }
            }
            var data = buffer.ToArray();
            if (!looksRight(data))
            {
                return PhotoError("That file isn't the picture it says it is.");
            }

            var user = await CurrentUser(http, db);
            var photo = await db.UserPhotos.FindAsync(user.Id);
            if (photo is null)
            {
                db.UserPhotos.Add(new UserPhoto { UserId = user.Id, Data = data, ContentType = contentType });
            }
            else
            {
                photo.Data = data;
                photo.ContentType = contentType;
            }
            user.PhotoUpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(AuthEndpoints.ToMe(user));
        });

        // Only your own photo. The address changes with every new photo (?v=…), so it can be cached for long.
        group.MapGet("/photo", async (HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var photo = await db.UserPhotos.AsNoTracking().SingleOrDefaultAsync(p => p.UserId == userId);
            if (photo is null)
            {
                return Results.NotFound();
            }
            http.Response.Headers.CacheControl = "private, max-age=31536000, immutable";
            http.Response.Headers.XContentTypeOptions = "nosniff";
            return Results.File(photo.Data, photo.ContentType);
        });

        group.MapDelete("/photo", async (HttpContext http, AppDbContext db) =>
        {
            var user = await CurrentUser(http, db);
            await db.UserPhotos.Where(p => p.UserId == user.Id).ExecuteDeleteAsync();
            user.PhotoUpdatedAt = null;
            await db.SaveChangesAsync();
            return Results.Ok(AuthEndpoints.ToMe(user));
        });

        // The welcome setup was finished or skipped: don't show it again. Saving happens with the other endpoints.
        group.MapPost("/setup-done", async (HttpContext http, AppDbContext db) =>
        {
            var user = await CurrentUser(http, db);
            user.SetupDoneAt ??= DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(AuthEndpoints.ToMe(user));
        });

        // The feature tour was finished or skipped (at any step): don't show it again.
        // The whole look at once: the app sends every setting, so nothing half-changed is kept.
        group.MapPut("/appearance", async (Appearance request, HttpContext http, AppDbContext db) =>
        {
            if (!Enum.IsDefined(request.Theme) || !Enum.IsDefined(request.Accent) || !Enum.IsDefined(request.Background) ||
                !Enum.IsDefined(request.TextSize) || !Enum.IsDefined(request.Corners))
            {
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["appearance"] = ["Pick one of the options."] });
            }

            var user = await CurrentUser(http, db);
            (user.Theme, user.Accent, user.Background, user.TextSize, user.Corners, user.ReduceMotion) =
                (request.Theme, request.Accent, request.Background, request.TextSize, request.Corners, request.ReduceMotion);
            await db.SaveChangesAsync();
            return Results.Ok(AuthEndpoints.ToMe(user));
        });

        group.MapPost("/tour-done", async (HttpContext http, AppDbContext db) =>
        {
            var user = await CurrentUser(http, db);
            user.TourDoneAt ??= DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(AuthEndpoints.ToMe(user));
        });

        // GET /api/profile/stats?today=2026-12-22 (the browser's local day, for the current streak).
        group.MapGet("/stats", async (DateOnly? today, HttpContext http, AppDbContext db) =>
            LifetimeStats.Compute(await RecordEndpoints.FinishedSessions(db, CurrentUserId(http)), LocalToday(today)));

        group.MapGet("/export", async (HttpContext http, AppDbContext db, IOptions<JsonOptions> json) =>
        {
            var user = await CurrentUser(http, db);
            var export = await BuildExport(db, user);
            var options = new JsonSerializerOptions(json.Value.SerializerOptions) { WriteIndented = true };
            return Results.File(
                JsonSerializer.SerializeToUtf8Bytes(export, options),
                "application/json",
                $"fittrack-export-{DateTime.UtcNow:yyyy-MM-dd}.json");
        });
    }

    private static async Task<DataExport> BuildExport(AppDbContext db, User user)
    {
        var workouts = await db.WorkoutSessions.AsNoTracking()
            .Include(s => s.Entries)
            .Where(s => s.UserId == user.Id && !s.InProgress)
            .OrderBy(s => s.Date).ThenBy(s => s.CreatedAt)
            .ToListAsync();
        var routines = await db.Routines.AsNoTracking()
            .Include(r => r.Items)
            .Where(r => r.UserId == user.Id)
            .OrderBy(r => r.CreatedAt)
            .ToListAsync();
        var mood = await db.MoodEntries.AsNoTracking()
            .Where(m => m.UserId == user.Id)
            .OrderBy(m => m.Date)
            .ToListAsync();
        var goals = await db.Goals.AsNoTracking()
            .Where(g => g.UserId == user.Id)
            .OrderBy(g => g.CreatedAt)
            .ToListAsync();
        var measurements = await db.BodyMeasurements.AsNoTracking()
            .Where(m => m.UserId == user.Id)
            .OrderBy(m => m.Date).ThenBy(m => m.Kind)
            .ToListAsync();

        return new DataExport(
            DateTimeOffset.UtcNow,
            AuthEndpoints.ToMe(user) with { PhotoUrl = null },
            workouts.Select(s => new ExportedWorkout(s.Date, s.Name, s.Type, s.Notes,
                s.Entries.OrderBy(e => e.Position)
                    .Select(e => new ExportedExercise(e.Name, TargetDto.From(e.Actual), e.Sets))
                    .ToList())).ToList(),
            routines.Select(RoutineDetail.From).ToList(),
            mood.Select(MoodEntryResponse.From).ToList(),
            goals.Select(g => new ExportedGoal(g.Metric, g.Type, g.Target, g.StartDate, g.EndDate)).ToList(),
            measurements.Select(MeasurementResponse.From).ToList());
    }

    private static Dictionary<string, string[]> Validate(SaveProfileRequest r)
    {
        var errors = new Dictionary<string, string[]>();
        var name = r.DisplayName?.Trim() ?? "";
        if (name.Length == 0)
        {
            errors["displayName"] = ["Enter a name."];
        }
        else if (name.Length > UserLimits.DisplayNameMaxLength)
        {
            errors["displayName"] = [$"At most {UserLimits.DisplayNameMaxLength} characters."];
        }

        if (r.HeightCm is { } h && (h < UserLimits.MinHeightCm || h > UserLimits.MaxHeightCm))
        {
            errors["heightCm"] = [$"Height must be between {UserLimits.MinHeightCm} and {UserLimits.MaxHeightCm} cm."];
        }

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (r.BirthDate is { } b && (b > today || b < new DateOnly(1900, 1, 1)))
        {
            errors["birthDate"] = ["Enter a real birthday."];
        }

        if (!Enum.IsDefined(r.WeightUnit))
        {
            errors["weightUnit"] = ["Choose kg or lb."];
        }
        if (!Enum.IsDefined(r.DistanceUnit))
        {
            errors["distanceUnit"] = ["Choose km or miles."];
        }
        return errors;
    }

    private static IResult PhotoError(string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { ["photo"] = [message] });

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");

    private static async Task<User> CurrentUser(HttpContext http, AppDbContext db) =>
        await db.Users.FindAsync(CurrentUserId(http))
        ?? throw new InvalidOperationException("The signed-in user no longer exists.");

    private static DateOnly LocalToday(DateOnly? today)
    {
        var utc = DateOnly.FromDateTime(DateTime.UtcNow);
        var day = today ?? utc;
        return day > utc.AddDays(1) ? utc.AddDays(1) : day < utc.AddDays(-1) ? utc.AddDays(-1) : day;
    }
}
