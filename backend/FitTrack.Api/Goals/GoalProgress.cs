using FitTrack.Api.Data;
using FitTrack.Api.Workouts;

namespace FitTrack.Api.Goals;

/// <summary>One week (from Monday) of a goal.</summary>
public record GoalWeek(DateOnly WeekStart, decimal Value, bool Reached);

/// <param name="Current">This week, or null once the goal has ended.</param>
/// <param name="Streak">Weeks reached in a row up to now. The running week adds to it, but can't break it.</param>
/// <param name="WeeksCounted">Weeks that count: all full ones, plus the running or a partial week if reached.</param>
/// <param name="Recent">The last weeks, oldest first, for the row of squares.</param>
public record GoalStatus(
    GoalWeek? Current, int Streak, int BestStreak, int WeeksReached, int WeeksCounted, List<GoalWeek> Recent);

/// <summary>
/// Works out how a goal is going. Pure (no database, no clock) so it is easy to test.
/// Weeks run Monday to Sunday. A week the goal only covers partly (made on a Friday, or ending on a
/// Tuesday) counts when it was reached and is left out when it wasn't.
/// </summary>
public static class GoalProgress
{
    public const int RecentWeeks = 8;

    public static bool HasEnded(Goal goal, DateOnly today) => goal.EndDate < today;

    public static GoalStatus Compute(Goal goal, IEnumerable<WorkoutSession> sessions, DateOnly today)
    {
        var ended = HasEnded(goal, today);
        var lastDay = ended ? goal.EndDate!.Value : today;
        var firstWeek = WorkoutStats.StartOfWeek(goal.StartDate);
        var lastWeek = WorkoutStats.StartOfWeek(lastDay);

        // Workouts from earlier in the starting week count too: "this week" means since Monday.
        var byWeek = sessions
            .Where(s => goal.Type is null || s.Type == goal.Type)
            .Where(s => goal.EndDate is null || s.Date <= goal.EndDate)
            .ToLookup(s => WorkoutStats.StartOfWeek(s.Date));

        var weeks = new List<GoalWeek>();
        for (var week = firstWeek; week <= lastWeek; week = week.AddDays(7))
        {
            var value = Measure(goal.Metric, byWeek[week]);
            var reached = value >= goal.Target;
            var running = !ended && week == lastWeek;
            var partial = goal.StartDate > week || goal.EndDate < week.AddDays(6);
            if (reached || running || !partial)
            {
                weeks.Add(new GoalWeek(week, value, reached));
            }
        }

        var current = ended ? null : weeks.LastOrDefault();
        var counted = current is { Reached: false } ? weeks[..^1] : weeks;

        int run = 0, best = 0;
        foreach (var week in counted)
        {
            run = week.Reached ? run + 1 : 0;
            best = Math.Max(best, run);
        }

        return new GoalStatus(
            current, run, best, counted.Count(w => w.Reached), counted.Count, weeks.TakeLast(RecentWeeks).ToList());
    }

    /// <summary>How far a set of workouts gets towards a goal of this metric (days, workouts, km or minutes).</summary>
    public static decimal Measure(GoalMetric metric, IEnumerable<WorkoutSession> sessions) => metric switch
    {
        GoalMetric.Days => sessions.Select(s => s.Date).Distinct().Count(),
        GoalMetric.Workouts => sessions.Count(),
        GoalMetric.DistanceKm => sessions.Sum(s => s.Entries.Sum(e => e.Actual.DistanceKm ?? 0)),
        GoalMetric.Minutes => sessions.Sum(s => s.Entries.Sum(e => e.Actual.DurationMinutes ?? 0)),
        _ => throw new ArgumentOutOfRangeException(nameof(metric)),
    };
}
