using System.Text.RegularExpressions;
using FitTrack.Api.Auth;
using FitTrack.Api.Challenges;
using FitTrack.Api.Data;
using FitTrack.Api.Records;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Achievements;

/// <param name="IsNew">Reached, but not shown to the user yet (the app celebrates it, then marks it seen).</param>
/// <param name="Month">For a completed monthly challenge: its month (first day).</param>
/// <param name="Challenge">For a completed monthly challenge: what it counted.</param>
public record AchievementResponse(
    string Key, AchievementMetric Metric, decimal Target, decimal Value, DateOnly? AchievedOn, bool IsNew,
    DateOnly? Month = null, ChallengeMetric? Challenge = null);

public record MarkSeenRequest(List<string>? Keys);

/// <summary>Achievements (/api/achievements): worked out from the history, plus which ones were already shown.</summary>
public static partial class AchievementEndpoints
{
    /// <summary>"Challenge:2026-12": a completed monthly challenge.</summary>
    public static string ChallengeKey(DateOnly month) => $"Challenge:{month:yyyy-MM}";

    [GeneratedRegex(@"^Challenge:[0-9]{4}-[0-9]{2}$")]
    private static partial Regex ChallengeKeyPattern();

    public static void MapAchievementEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/achievements").RequireAuthorization();

        // GET /api/achievements?today=2026-12-22 (the browser's local day, for goals' running week).
        group.MapGet("/", async (DateOnly? today, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var data = await LoadAsync(db, userId);
            var achievements = Achievements.Compute(data, LocalToday(today));
            var seen = await db.AchievementsSeen.Where(a => a.UserId == userId).Select(a => a.Key).ToListAsync();

            // Completed monthly challenges count as achievements too, newest month first.
            var challenges = (await ChallengeEndpoints.WithProgressAsync(db, userId, data.Sessions, data.MoodDays))
                .Where(c => c.CompletedOn is not null)
                .Select(c => (Key: ChallengeKey(c.Month), c));

            return achievements
                .Select(a => new AchievementResponse(a.Key, a.Metric, a.Target, a.Value, a.AchievedOn,
                    a.AchievedOn is not null && !seen.Contains(a.Key)))
                .Concat(challenges.Select(x => new AchievementResponse(x.Key, AchievementMetric.Challenge, x.c.Target,
                    x.c.Value, x.c.CompletedOn, !seen.Contains(x.Key), x.c.Month, x.c.Metric)))
                .ToList();
        });

        // After the app showed them. Unknown keys are ignored; seeing one twice is fine.
        group.MapPost("/seen", async (MarkSeenRequest request, HttpContext http, AppDbContext db) =>
        {
            var known = Achievements.Catalog.Select(a => Achievements.KeyOf(a.Metric, a.Target)).ToHashSet();
            var keys = (request.Keys ?? []).Where(k => known.Contains(k) || ChallengeKeyPattern().IsMatch(k)).Distinct().ToList();
            if (keys.Count == 0) return Results.NoContent();

            var userId = CurrentUserId(http);
            var already = await db.AchievementsSeen
                .Where(a => a.UserId == userId && keys.Contains(a.Key))
                .Select(a => a.Key)
                .ToListAsync();
            db.AchievementsSeen.AddRange(keys.Except(already).Select(k => new AchievementSeen { UserId = userId, Key = k }));
            await db.SaveChangesAsync();
            return Results.NoContent();
        });
    }

    private static async Task<AchievementData> LoadAsync(AppDbContext db, Guid userId)
    {
        var sessions = await RecordEndpoints.FinishedSessions(db, userId);
        var moodDays = await db.MoodEntries.Where(m => m.UserId == userId).Select(m => m.Date).ToListAsync();
        var goals = await db.Goals.AsNoTracking().Where(g => g.UserId == userId).ToListAsync();

        // Programs the user did days of: which program each day belongs to, and how many days they have.
        var dayIds = sessions.Where(s => s.ProgramDayId is not null).Select(s => s.ProgramDayId!.Value).Distinct().ToList();
        var programOfDay = await db.ProgramDays
            .Where(d => dayIds.Contains(d.Id))
            .ToDictionaryAsync(d => d.Id, d => d.ProgramId);
        var programIds = programOfDay.Values.Distinct().ToList();
        var dayCounts = await db.ProgramDays
            .Where(d => programIds.Contains(d.ProgramId))
            .GroupBy(d => d.ProgramId)
            .ToDictionaryAsync(g => g.Key, g => g.Count());

        return new AchievementData(sessions, moodDays, goals, programOfDay, dayCounts);
    }

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");

    private static DateOnly LocalToday(DateOnly? today)
    {
        var utc = DateOnly.FromDateTime(DateTime.UtcNow);
        var day = today ?? utc;
        return day > utc.AddDays(1) ? utc.AddDays(1) : day < utc.AddDays(-1) ? utc.AddDays(-1) : day;
    }
}
