using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Records;

/// <summary>Personal records (/api/records), worked out from the finished workouts.</summary>
public static class RecordEndpoints
{
    public static void MapRecordEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/records", async (HttpContext http, AppDbContext db) =>
        {
            var userId = http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
            return PersonalRecords.Current(await FinishedSessions(db, userId));
        }).RequireAuthorization();
    }

    /// <summary>All finished workouts of a user, with their exercises.</summary>
    public static Task<List<WorkoutSession>> FinishedSessions(AppDbContext db, Guid userId) =>
        db.WorkoutSessions
            .AsNoTracking()
            .Include(s => s.Entries)
            .Where(s => s.UserId == userId && !s.InProgress)
            .ToListAsync();

    /// <summary>The records a workout set, for its detail response. None while it is in progress.</summary>
    public static async Task<List<NewRecord>> SetInAsync(AppDbContext db, WorkoutSession session) =>
        session.InProgress ? [] : PersonalRecords.SetIn(session.Id, await FinishedSessions(db, session.UserId));
}
