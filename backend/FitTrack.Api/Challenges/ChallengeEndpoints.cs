using System.Globalization;
using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using FitTrack.Api.Records;
using FitTrack.Api.Routines;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Challenges;

public record SaveChallengeRequest(ChallengeMetric Metric, decimal Target);

/// <param name="Month">The first day of its month.</param>
public record ChallengeResponse(DateOnly Month, ChallengeMetric Metric, decimal Target, decimal Value, DateOnly? CompletedOn);

/// <summary>Everything the app shows about challenges, in one response.</summary>
/// <param name="Month">The current month (its first day).</param>
/// <param name="CanChangeUntil">The last day the current challenge can be picked again or removed.</param>
/// <param name="CanChange">Whether that is still possible today.</param>
/// <param name="Past">Earlier months with a challenge, newest first.</param>
public record ChallengesResponse(
    DateOnly Month,
    int DaysInMonth,
    DateOnly Today,
    DateOnly CanChangeUntil,
    bool CanChange,
    ChallengeResponse? Current,
    List<ChallengeSuggestion> Suggestions,
    List<ChallengeResponse> Past);

/// <summary>
/// Monthly challenges (/api/challenges). Every call takes ?today=2026-12-22, the browser's local day,
/// so "this month" matches what the user sees.
/// </summary>
public static class ChallengeEndpoints
{
    public static void MapChallengeEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/challenges").RequireAuthorization();

        group.MapGet("/", async (DateOnly? today, HttpContext http, AppDbContext db) =>
            await BuildAsync(db, CurrentUserId(http), LocalToday(today)));

        // Pick this month's challenge, or pick again (until the 7th).
        group.MapPut("/current", async (SaveChallengeRequest request, DateOnly? today, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var day = LocalToday(today);
            var month = Challenges.MonthOf(day);

            var errors = Validate(request, month);
            if (errors.Count > 0) return Results.ValidationProblem(errors.ToDictionary());

            var challenge = await db.MonthlyChallenges.SingleOrDefaultAsync(c => c.UserId == userId && c.Month == month);
            if (challenge is null)
            {
                // Picking late is fine; it is just set from the start.
                challenge = new MonthlyChallenge { UserId = userId, Month = month };
                db.MonthlyChallenges.Add(challenge);
            }
            else if (!Challenges.CanChange(day))
            {
                return Locked(month);
            }

            challenge.Metric = request.Metric;
            challenge.Target = request.Target;
            challenge.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(await BuildAsync(db, userId, day));
        });

        group.MapDelete("/current", async (DateOnly? today, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var day = LocalToday(today);
            var month = Challenges.MonthOf(day);
            var challenge = await db.MonthlyChallenges.SingleOrDefaultAsync(c => c.UserId == userId && c.Month == month);
            if (challenge is null) return Results.NotFound();
            if (!Challenges.CanChange(day)) return Locked(month);

            db.MonthlyChallenges.Remove(challenge);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });
    }

    /// <summary>The user's challenges with their progress, for the achievements too.</summary>
    public static async Task<List<ChallengeResponse>> WithProgressAsync(
        AppDbContext db, Guid userId, IReadOnlyCollection<WorkoutSession> sessions, IReadOnlyCollection<DateOnly> moodDays)
    {
        var challenges = await db.MonthlyChallenges.AsNoTracking().Where(c => c.UserId == userId).ToListAsync();
        return challenges
            .OrderByDescending(c => c.Month)
            .Select(c =>
            {
                var progress = Challenges.Progress(c, sessions, moodDays);
                return new ChallengeResponse(c.Month, c.Metric, c.Target, progress.Value, progress.CompletedOn);
            })
            .ToList();
    }

    private static async Task<ChallengesResponse> BuildAsync(AppDbContext db, Guid userId, DateOnly today)
    {
        var month = Challenges.MonthOf(today);
        var sessions = await RecordEndpoints.FinishedSessions(db, userId);
        var moodDays = await db.MoodEntries.Where(m => m.UserId == userId).Select(m => m.Date).ToListAsync();
        var all = await WithProgressAsync(db, userId, sessions, moodDays);

        return new ChallengesResponse(
            month,
            Challenges.DaysIn(month),
            today,
            month.AddDays(Challenges.LastChangeDay - 1),
            Challenges.CanChange(today),
            all.FirstOrDefault(c => c.Month == month),
            Challenges.Suggest(sessions, moodDays, today),
            all.Where(c => c.Month < month).ToList());
    }

    private static ErrorBag Validate(SaveChallengeRequest request, DateOnly month)
    {
        var errors = new ErrorBag();
        if (!Enum.IsDefined(request.Metric))
        {
            errors.Add("metric", "Pick what to count.");
            return errors;
        }

        var (min, max, whole, unit) = Challenges.Limits(request.Metric, month);
        if (request.Target < min || request.Target > max)
        {
            errors.Add("target", string.Create(CultureInfo.InvariantCulture, $"Enter {min:#,0.##}–{max:#,0.##} {unit}."));
        }
        else if (whole && request.Target % 1 != 0)
        {
            errors.Add("target", "Enter a whole number.");
        }
        else if (decimal.Round(request.Target, 2) != request.Target)
        {
            errors.Add("target", "Use at most 2 decimals.");
        }
        return errors;
    }

    private static IResult Locked(DateOnly month) => Results.Problem(
        statusCode: StatusCodes.Status409Conflict,
        title: "This month's challenge is set",
        detail: string.Create(CultureInfo.InvariantCulture, $"A challenge can be changed until the {Challenges.LastChangeDay}th of {month:MMMM}."));

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");

    /// <summary>The browser's day, kept within a day of UTC: no real time zone is further off.</summary>
    private static DateOnly LocalToday(DateOnly? today)
    {
        var utc = DateOnly.FromDateTime(DateTime.UtcNow);
        var day = today ?? utc;
        return day > utc.AddDays(1) ? utc.AddDays(1) : day < utc.AddDays(-1) ? utc.AddDays(-1) : day;
    }
}
