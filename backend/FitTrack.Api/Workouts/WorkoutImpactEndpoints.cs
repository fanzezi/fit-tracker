using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using FitTrack.Api.Records;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Workouts;

/// <summary>GET /api/workouts/{id}/impact?today=: what a finished workout did for your goals and challenge.</summary>
public static class WorkoutImpactEndpoints
{
    public static void MapWorkoutImpactEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/workouts/{id:guid}/impact", async (Guid id, DateOnly? today, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var workout = await db.WorkoutSessions
                .AsNoTracking()
                .Include(s => s.Entries)
                .FirstOrDefaultAsync(s => s.Id == id && s.UserId == userId);
            if (workout is null) return Results.NotFound();

            var goals = await db.Goals.AsNoTracking().Where(g => g.UserId == userId).ToListAsync();
            var month = Challenges.Challenges.MonthOf(workout.Date);
            var challenge = await db.MonthlyChallenges.AsNoTracking()
                .FirstOrDefaultAsync(c => c.UserId == userId && c.Month == month);
            var sessions = await RecordEndpoints.FinishedSessions(db, userId);
            var moodDays = await db.MoodEntries.Where(m => m.UserId == userId).Select(m => m.Date).ToListAsync();

            return Results.Ok(WorkoutImpact.Compute(workout, goals, challenge, sessions, moodDays, LocalToday(today)));
        }).RequireAuthorization();
    }

    private static DateOnly LocalToday(DateOnly? today)
    {
        var utc = DateOnly.FromDateTime(DateTime.UtcNow);
        var day = today ?? utc;
        return day > utc.AddDays(1) ? utc.AddDays(1) : day < utc.AddDays(-1) ? utc.AddDays(-1) : day;
    }

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
}
