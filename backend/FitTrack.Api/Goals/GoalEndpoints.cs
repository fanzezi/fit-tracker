using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using FitTrack.Api.Routines;
using FitTrack.Api.Workouts;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Goals;

public record SaveGoalRequest(GoalMetric Metric, RoutineType? Type, decimal Target, DateOnly? EndDate);

public record GoalResponse(
    Guid Id, GoalMetric Metric, RoutineType? Type, decimal Target, DateOnly StartDate, DateOnly? EndDate,
    bool Ended, GoalStatus Status);

/// <summary>
/// Personal weekly goals (/api/goals). Every call takes ?today=2026-12-21, the browser's local day,
/// so "this week" matches what the user sees.
/// </summary>
public static class GoalEndpoints
{
    private const int MaxYearsAhead = 5;

    public static void MapGoalEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/goals").RequireAuthorization();

        // Running goals first (oldest first), then ended ones (latest first).
        group.MapGet("/", async (DateOnly? today, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var day = LocalToday(today);
            var goals = await db.Goals.AsNoTracking().Where(g => g.UserId == userId).ToListAsync();
            var sessions = await SessionsFor(goals, userId, db);

            return goals
                .OrderBy(g => GoalProgress.HasEnded(g, day))
                .ThenByDescending(g => GoalProgress.HasEnded(g, day) ? g.EndDate : null)
                .ThenBy(g => g.CreatedAt)
                .Select(g => ToResponse(g, sessions, day))
                .ToList();
        });

        group.MapPost("/", async (SaveGoalRequest request, DateOnly? today, HttpContext http, AppDbContext db) =>
        {
            var day = LocalToday(today);
            var errors = Validate(request, day, existing: null);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors.ToDictionary());
            }

            var goal = new Goal { UserId = CurrentUserId(http), StartDate = day };
            Apply(goal, request);
            db.Goals.Add(goal);
            await db.SaveChangesAsync();
            return Results.Created($"/api/goals/{goal.Id}",
                ToResponse(goal, await SessionsFor([goal], goal.UserId, db), day));
        });

        // Changing the target also re-judges earlier weeks: only one version of a goal is kept.
        group.MapPut("/{id:guid}", async (Guid id, SaveGoalRequest request, DateOnly? today, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var goal = await db.Goals.SingleOrDefaultAsync(g => g.Id == id && g.UserId == userId);
            if (goal is null)
            {
                return Results.NotFound();
            }

            var day = LocalToday(today);
            var errors = Validate(request, day, goal);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors.ToDictionary());
            }

            Apply(goal, request);
            goal.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(ToResponse(goal, await SessionsFor([goal], userId, db), day));
        });

        group.MapDelete("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var deleted = await db.Goals.Where(g => g.Id == id && g.UserId == userId).ExecuteDeleteAsync();
            return deleted == 0 ? Results.NotFound() : Results.NoContent();
        });
    }

    private static void Apply(Goal goal, SaveGoalRequest request)
    {
        goal.Metric = request.Metric;
        goal.Type = request.Type;
        goal.Target = request.Target;
        goal.EndDate = request.EndDate;
    }

    private static ErrorBag Validate(SaveGoalRequest request, DateOnly today, Goal? existing)
    {
        var errors = new ErrorBag();

        var (min, max, unit) = request.Metric switch
        {
            GoalMetric.Days => (1m, 7m, "days"),
            GoalMetric.Workouts => (1m, 50m, "workouts"),
            GoalMetric.DistanceKm => (0.1m, 1000m, "km"),
            _ => (1m, 10080m, "minutes"),
        };
        if (request.Target < min || request.Target > max)
        {
            errors.Add("target", FormattableString.Invariant($"Enter {min}–{max} {unit} a week."));
        }
        else if (request.Metric is GoalMetric.Days or GoalMetric.Workouts && request.Target % 1 != 0)
        {
            errors.Add("target", "Enter a whole number.");
        }
        else if (decimal.Round(request.Target, 2) != request.Target)
        {
            errors.Add("target", "Use at most 2 decimals.");
        }

        // Gym and yoga exercises have no distance, so such a goal could never be reached.
        if (request.Metric == GoalMetric.DistanceKm && request.Type is RoutineType.Gym or RoutineType.Yoga)
        {
            errors.Add("type", "Distance is only logged for running and other workouts.");
        }

        if (request.EndDate is { } end && end != existing?.EndDate)
        {
            if (end < today)
            {
                errors.Add("endDate", "Pick today or a later day.");
            }
            else if (end > today.AddYears(MaxYearsAhead))
            {
                errors.Add("endDate", $"Pick a day within {MaxYearsAhead} years.");
            }
        }

        return errors;
    }

    /// <summary>The finished workouts that can matter for these goals.</summary>
    private static async Task<List<WorkoutSession>> SessionsFor(List<Goal> goals, Guid userId, AppDbContext db)
    {
        if (goals.Count == 0)
        {
            return [];
        }

        var from = WorkoutStats.StartOfWeek(goals.Min(g => g.StartDate));
        return await db.WorkoutSessions
            .AsNoTracking()
            .Include(s => s.Entries)
            .Where(s => s.UserId == userId && !s.InProgress && s.Date >= from)
            .ToListAsync();
    }

    private static GoalResponse ToResponse(Goal g, List<WorkoutSession> sessions, DateOnly today) =>
        new(g.Id, g.Metric, g.Type, g.Target, g.StartDate, g.EndDate,
            GoalProgress.HasEnded(g, today), GoalProgress.Compute(g, sessions, today));

    /// <summary>The browser's day, kept within a day of UTC: no real time zone is further off.</summary>
    private static DateOnly LocalToday(DateOnly? today)
    {
        var utc = DateOnly.FromDateTime(DateTime.UtcNow);
        var day = today ?? utc;
        return day > utc.AddDays(1) ? utc.AddDays(1) : day < utc.AddDays(-1) ? utc.AddDays(-1) : day;
    }

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
}
