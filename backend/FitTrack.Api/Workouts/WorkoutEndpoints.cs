using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using FitTrack.Api.Records;
using FitTrack.Api.Routines;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Workouts;

/// <summary>Logged workouts (/api/workouts) and the dashboard numbers (/api/stats).</summary>
public static class WorkoutEndpoints
{
    private const int DefaultRangeDays = 30;
    private const int MaxRangeDays = 366;
    private static readonly DateOnly EarliestDate = new(2000, 1, 1);

    public static void MapWorkoutEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/workouts").RequireAuthorization();

        // GET /api/workouts?from=2026-12-01&to=2026-12-31 (inclusive, newest first). Default: last 30 days.
        group.MapGet("/", async (DateOnly? from, DateOnly? to, HttpContext http, AppDbContext db) =>
        {
            var end = to ?? LatestAllowedDate();
            var start = from ?? end.AddDays(-(DefaultRangeDays - 1));
            if (start > end || end.DayNumber - start.DayNumber + 1 > MaxRangeDays)
            {
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["from"] = [$"'from' must be on or before 'to', and the range at most {MaxRangeDays} days."],
                });
            }

            var userId = CurrentUserId(http);
            var sessions = await db.WorkoutSessions
                .AsNoTracking()
                .Include(s => s.Entries)
                .Where(s => s.UserId == userId && !s.InProgress && s.Date >= start && s.Date <= end)
                .OrderByDescending(s => s.Date)
                .ThenByDescending(s => s.CreatedAt)
                .ToListAsync();

            return Results.Ok(sessions.Select(WorkoutSummary.From).ToList());
        });

        group.MapGet("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var session = await FindOwned(db, id, CurrentUserId(http));
            return session is null
                ? Results.NotFound()
                : Results.Ok(WorkoutDetail.From(session, await RecordEndpoints.SetInAsync(db, session)));
        });

        group.MapPost("/", async (SaveWorkoutRequest request, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var (errors, link) = await Validate(request, userId, db, existing: null);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            var session = new WorkoutSession { Name = "", UserId = userId };
            Apply(session, request, link);
            db.WorkoutSessions.Add(session);
            await db.SaveChangesAsync();

            return Results.Created($"/api/workouts/{session.Id}",
                WorkoutDetail.From(session, await RecordEndpoints.SetInAsync(db, session)));
        });

        group.MapPut("/{id:guid}", async (Guid id, SaveWorkoutRequest request, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var session = await FindOwned(db, id, userId);
            if (session is null)
            {
                return Results.NotFound();
            }

            if (session.InProgress || session.Entries.Any(e => e.Sets.Count > 0))
            {
                // The form only knows one line per exercise; these are edited in focus mode.
                return Results.Problem("This workout is logged set by set. Edit it in focus mode.",
                    statusCode: StatusCodes.Status409Conflict);
            }

            var (errors, link) = await Validate(request, userId, db, session);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            Apply(session, request, link);
            session.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();

            return Results.Ok(WorkoutDetail.From(session, await RecordEndpoints.SetInAsync(db, session)));
        });

        group.MapDelete("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var deleted = await db.WorkoutSessions
                .Where(s => s.Id == id && s.UserId == userId)
                .ExecuteDeleteAsync();
            return deleted == 0 ? Results.NotFound() : Results.NoContent();
        });

        // GET /api/stats?today=2026-12-17 — "today" is the browser's local day (defaults to UTC today).
        app.MapGet("/api/stats", async (DateOnly? today, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var sessions = await db.WorkoutSessions
                .AsNoTracking()
                .Include(s => s.Entries)
                .Where(s => s.UserId == userId && !s.InProgress)
                .ToListAsync();

            return Results.Ok(WorkoutStats.Compute(sessions, today ?? DateOnly.FromDateTime(DateTime.UtcNow)));
        }).RequireAuthorization();
    }

    /// <summary>Which program day a workout completes, and for which run through the program.</summary>
    private readonly record struct ProgramLink(Guid? DayId, Guid? EnrollmentId);

    private static async Task<(Dictionary<string, string[]> Errors, ProgramLink Link)> Validate(
        SaveWorkoutRequest request, Guid userId, AppDbContext db, WorkoutSession? existing)
    {
        var errors = new ErrorBag();
        var link = await ResolveProgramLink(request, userId, db, existing, errors);

        if (request.Date > LatestAllowedDate())
        {
            errors.Add("date", "You can't log a workout for a future day.");
        }
        else if (request.Date < EarliestDate)
        {
            errors.Add("date", "That date is too far in the past.");
        }

        RoutineValidator.ValidateName(request.Name, errors);
        RoutineValidator.ValidateNotes(request.Notes, errors);

        if (request.RoutineId is { } routineId &&
            !await db.Routines.AnyAsync(r => r.Id == routineId && r.UserId == userId))
        {
            errors.Add("routineId", "Routine not found.");
        }

        if (!Enum.IsDefined(request.Type))
        {
            errors.Add("type", "Unknown workout type.");
            return (errors.ToDictionary(), link);
        }

        var items = (request.Items ?? []).Select(i => new ExerciseInput(i.Name, i.Actual)).ToList();
        RoutineValidator.ValidateExercises(request.Type, items, "actual", errors);
        return (errors.ToDictionary(), link);
    }

    /// <summary>
    /// A workout can complete a day of the program you follow. Keeping a link that is already
    /// there is always fine (even after switching programs); a new link must be to a day of
    /// the program you follow now.
    /// </summary>
    private static async Task<ProgramLink> ResolveProgramLink(
        SaveWorkoutRequest request, Guid userId, AppDbContext db, WorkoutSession? existing, ErrorBag errors)
    {
        if (request.ProgramDayId is not { } dayId)
        {
            return new ProgramLink(null, null);
        }

        if (existing?.ProgramDayId == dayId)
        {
            return new ProgramLink(existing.ProgramDayId, existing.EnrollmentId);
        }

        var enrollment = await db.ProgramEnrollments.AsNoTracking().SingleOrDefaultAsync(e => e.UserId == userId);
        var inProgram = enrollment is not null &&
            await db.ProgramDays.AnyAsync(d => d.Id == dayId && d.ProgramId == enrollment.ProgramId);
        if (!inProgram)
        {
            errors.Add("programDayId", "That day isn't part of the program you're following.");
            return new ProgramLink(null, null);
        }

        return new ProgramLink(dayId, enrollment!.Id);
    }

    private static void Apply(WorkoutSession session, SaveWorkoutRequest request, ProgramLink link)
    {
        session.ProgramDayId = link.DayId;
        session.EnrollmentId = link.EnrollmentId;
        session.Date = request.Date;
        session.RoutineId = request.RoutineId;
        session.Name = request.Name!.Trim();
        session.Type = request.Type;
        session.Notes = string.IsNullOrWhiteSpace(request.Notes) ? null : request.Notes.Trim();

        session.Entries.Clear();
        var position = 0;
        foreach (var item in request.Items ?? [])
        {
            session.Entries.Add(new SessionEntry
            {
                Name = item.Name!.Trim(),
                Position = position++,
                Actual = (item.Actual ?? new TargetDto()).ToEntity(),
            });
        }
    }

    internal static Task<WorkoutSession?> FindOwned(AppDbContext db, Guid id, Guid userId) =>
        db.WorkoutSessions
            .Include(s => s.Entries)
            .SingleOrDefaultAsync(s => s.Id == id && s.UserId == userId);

    /// <summary>Up to one day past the UTC date, for time zones ahead of UTC.</summary>
    internal static DateOnly LatestAllowedDate() => DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1);

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
}
