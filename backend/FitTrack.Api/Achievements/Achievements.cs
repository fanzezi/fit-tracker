using System.Globalization;
using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Goals;
using FitTrack.Api.Records;
using FitTrack.Api.Workouts;

namespace FitTrack.Api.Achievements;

/// <summary>What an achievement counts. The app names and groups them; the server only measures.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<AchievementMetric>))]
public enum AchievementMetric
{
    Workouts,
    StreakDays,      // training days in a row (best)
    ActiveWeeks,     // weeks in a row with at least one workout (best)
    DistanceKm,
    VolumeKg,
    Minutes,
    WorkoutTypes,    // different types tried (gym, yoga, running, other)
    Exercises,       // different exercises logged
    Records,         // personal records beaten (not first values)
    GoalWeeks,       // weeks a goal was reached
    GoalStreak,      // weeks in a row one goal was reached (best)
    ProgramWorkouts, // workouts done as a program day
    ProgramsCompleted,
    FocusWorkouts,   // workouts logged set by set in focus mode
    MoodDays,
    MoodStreak,      // days in a row with a mood check-in (best)
    Weekends,        // weekends with a workout on both Saturday and Sunday
    Comebacks,       // workouts after a break of two weeks or more
    Challenge,       // a monthly challenge completed (not in the catalog: one per month you pick one)
}

/// <summary>
/// One achievement: reach <see cref="Target"/> of a metric. <see cref="Value"/> is how far along you are,
/// <see cref="AchievedOn"/> the day it was reached (null: not yet).
/// </summary>
public record Achievement(string Key, AchievementMetric Metric, decimal Target, decimal Value, DateOnly? AchievedOn);

/// <summary>Everything achievements look at, already loaded for one user.</summary>
public record AchievementData(
    IReadOnlyCollection<WorkoutSession> Sessions,
    IReadOnlyCollection<DateOnly> MoodDays,
    IReadOnlyCollection<Goal> Goals,
    // Program day → its program, and how many days each program has (for "completed a program").
    IReadOnlyDictionary<Guid, Guid> ProgramOfDay,
    IReadOnlyDictionary<Guid, int> ProgramDayCounts);

/// <summary>
/// Achievements, worked out from a user's history (nothing is stored but which ones were seen).
/// Each metric is replayed in date order, so every achievement knows the day it was reached.
/// Pure (no database, no clock) so it is easy to test.
/// </summary>
public static class Achievements
{
    public const int ComebackDays = 14;

    /// <summary>All achievements, in the order the app shows them.</summary>
    public static readonly IReadOnlyList<(AchievementMetric Metric, decimal Target)> Catalog =
    [
        .. Many(AchievementMetric.Workouts, 1, 10, 25, 50, 100, 250, 500),
        .. Many(AchievementMetric.StreakDays, 3, 7, 14, 30),
        .. Many(AchievementMetric.ActiveWeeks, 4, 12, 26),
        .. Many(AchievementMetric.DistanceKm, 10, 42.2m, 100, 500, 1000),
        .. Many(AchievementMetric.VolumeKg, 1_000, 10_000, 100_000, 1_000_000),
        .. Many(AchievementMetric.Minutes, 600, 3_000, 6_000),
        .. Many(AchievementMetric.WorkoutTypes, 4),
        .. Many(AchievementMetric.Exercises, 10, 25),
        .. Many(AchievementMetric.Records, 1, 10, 50),
        .. Many(AchievementMetric.GoalWeeks, 1, 10),
        .. Many(AchievementMetric.GoalStreak, 4),
        .. Many(AchievementMetric.ProgramWorkouts, 1, 10),
        .. Many(AchievementMetric.ProgramsCompleted, 1),
        .. Many(AchievementMetric.FocusWorkouts, 1, 10),
        .. Many(AchievementMetric.MoodDays, 1, 30, 100),
        .. Many(AchievementMetric.MoodStreak, 7, 30),
        .. Many(AchievementMetric.Weekends, 1),
        .. Many(AchievementMetric.Comebacks, 1),
    ];

    /// <summary>"Workouts:10", "DistanceKm:42.2": stable, so the app can remember which ones were seen.</summary>
    public static string KeyOf(AchievementMetric metric, decimal target) =>
        $"{metric}:{target.ToString("0.##", CultureInfo.InvariantCulture)}";

    public static List<Achievement> Compute(AchievementData data, DateOnly today)
    {
        var sessions = data.Sessions
            .Where(s => !s.InProgress)
            .OrderBy(s => s.Date).ThenBy(s => s.CreatedAt)
            .ToList();

        // Each metric as a timeline: (day, value so far), never going down.
        var timelines = new Dictionary<AchievementMetric, List<(DateOnly Day, decimal Value)>>
        {
            [AchievementMetric.Workouts] = Running(sessions, _ => 1),
            [AchievementMetric.DistanceKm] = Running(sessions, s => s.Entries.Sum(e => e.Actual.DistanceKm ?? 0)),
            [AchievementMetric.VolumeKg] = Running(sessions, s => s.Entries.Sum(WorkoutMath.VolumeKg)),
            [AchievementMetric.Minutes] = Running(sessions, s => s.Entries.Sum(e => e.Actual.DurationMinutes ?? 0)),
            [AchievementMetric.FocusWorkouts] = Running(sessions, s => s.Entries.Any(e => e.Sets.Count > 0) ? 1 : 0),
            [AchievementMetric.ProgramWorkouts] = Running(sessions, s => s.ProgramDayId is null ? 0 : 1),
            [AchievementMetric.StreakDays] = BestRun(sessions.Select(s => s.Date)),
            [AchievementMetric.ActiveWeeks] = WeekRun(sessions.Select(s => s.Date)),
            [AchievementMetric.WorkoutTypes] = Distinct(sessions.Select(s => (s.Date, (object)s.Type))),
            [AchievementMetric.Exercises] = Distinct(sessions.SelectMany(s =>
                s.Entries.Select(e => PersonalRecords.Key(e.Name)).Where(k => k.Length > 0).Select(k => (s.Date, (object)k)))),
            [AchievementMetric.Records] = Records(sessions),
            [AchievementMetric.ProgramsCompleted] = ProgramsCompleted(sessions, data),
            [AchievementMetric.MoodDays] = Count(data.MoodDays),
            [AchievementMetric.MoodStreak] = BestRun(data.MoodDays),
            [AchievementMetric.Weekends] = Weekends(sessions),
            [AchievementMetric.Comebacks] = Comebacks(sessions),
        };
        var (goalWeeks, goalStreak) = GoalTimelines(data.Goals, sessions, today);
        timelines[AchievementMetric.GoalWeeks] = goalWeeks;
        timelines[AchievementMetric.GoalStreak] = goalStreak;

        return Catalog.Select(a =>
        {
            var timeline = timelines[a.Metric];
            var value = timeline.Count > 0 ? timeline[^1].Value : 0;
            var hit = timeline.FirstOrDefault(p => p.Value >= a.Target);
            DateOnly? reached = hit.Value >= a.Target ? hit.Day : null; // targets are all above 0
            return new Achievement(KeyOf(a.Metric, a.Target), a.Metric, a.Target, value, reached);
        }).ToList();
    }

    private static IEnumerable<(AchievementMetric, decimal)> Many(AchievementMetric metric, params decimal[] targets) =>
        targets.Select(t => (metric, t));

    /// <summary>A running total over the workouts, in order.</summary>
    private static List<(DateOnly, decimal)> Running(List<WorkoutSession> sessions, Func<WorkoutSession, decimal> amount)
    {
        var total = 0m;
        var points = new List<(DateOnly, decimal)>();
        foreach (var s in sessions)
        {
            var add = amount(s);
            if (add <= 0) continue;
            total += add;
            points.Add((s.Date, total));
        }
        return points;
    }

    /// <summary>How many there were, one per day, in order.</summary>
    private static List<(DateOnly, decimal)> Count(IEnumerable<DateOnly> days) =>
        days.Distinct().Order().Select((d, i) => (d, (decimal)(i + 1))).ToList();

    /// <summary>The longest run so far of days in a row, recorded each time it grows.</summary>
    private static List<(DateOnly, decimal)> BestRun(IEnumerable<DateOnly> days)
    {
        var points = new List<(DateOnly, decimal)>();
        DateOnly? previous = null;
        int run = 0, best = 0;
        foreach (var day in days.Distinct().Order())
        {
            run = previous is { } p && day.DayNumber - p.DayNumber == 1 ? run + 1 : 1;
            previous = day;
            if (run > best)
            {
                best = run;
                points.Add((day, best));
            }
        }
        return points;
    }

    /// <summary>The longest run so far of weeks in a row with a workout, on the day of that week's first workout.</summary>
    private static List<(DateOnly, decimal)> WeekRun(IEnumerable<DateOnly> days)
    {
        var points = new List<(DateOnly, decimal)>();
        DateOnly? previousWeek = null;
        int run = 0, best = 0;
        foreach (var day in days.Distinct().Order())
        {
            var week = WorkoutStats.StartOfWeek(day);
            if (week == previousWeek) continue;
            run = previousWeek is { } p && week.DayNumber - p.DayNumber == 7 ? run + 1 : 1;
            previousWeek = week;
            if (run > best)
            {
                best = run;
                points.Add((day, best));
            }
        }
        return points;
    }

    /// <summary>How many different things so far, recorded each time a new one appears.</summary>
    private static List<(DateOnly, decimal)> Distinct(IEnumerable<(DateOnly Day, object Thing)> items)
    {
        var seen = new HashSet<object>();
        var points = new List<(DateOnly, decimal)>();
        foreach (var (day, thing) in items)
        {
            if (seen.Add(thing)) points.Add((day, seen.Count));
        }
        return points;
    }

    /// <summary>Personal records beaten. A first value isn't one.</summary>
    private static List<(DateOnly, decimal)> Records(List<WorkoutSession> sessions)
    {
        var count = 0m;
        return PersonalRecords.Improvements(sessions)
            .Where(r => r.Previous is not null)
            .Select(r => (r.Session.Date, ++count))
            .ToList();
    }

    /// <summary>A program is completed once every one of its days was done (in any run through it).</summary>
    private static List<(DateOnly, decimal)> ProgramsCompleted(List<WorkoutSession> sessions, AchievementData data)
    {
        var doneDays = new Dictionary<Guid, HashSet<Guid>>();
        var points = new List<(DateOnly, decimal)>();
        foreach (var s in sessions)
        {
            if (s.ProgramDayId is not { } dayId || !data.ProgramOfDay.TryGetValue(dayId, out var program)) continue;
            var days = doneDays.TryGetValue(program, out var set) ? set : doneDays[program] = [];
            if (days.Add(dayId) && data.ProgramDayCounts.TryGetValue(program, out var total) && days.Count == total)
            {
                points.Add((s.Date, points.Count + 1));
            }
        }
        return points;
    }

    /// <summary>Weekends with a workout on both Saturday and Sunday, counted on the Sunday.</summary>
    private static List<(DateOnly, decimal)> Weekends(List<WorkoutSession> sessions)
    {
        var days = sessions.Select(s => s.Date).ToHashSet();
        return Count(days.Where(d => d.DayOfWeek == DayOfWeek.Sunday && days.Contains(d.AddDays(-1))));
    }

    /// <summary>Workouts after a break of at least <see cref="ComebackDays"/> days.</summary>
    private static List<(DateOnly, decimal)> Comebacks(List<WorkoutSession> sessions)
    {
        var days = sessions.Select(s => s.Date).Distinct().Order().ToList();
        return Count(days.Where((d, i) => i > 0 && d.DayNumber - days[i - 1].DayNumber >= ComebackDays));
    }

    /// <summary>
    /// Weeks any goal was reached (on the day it was reached), and the best run of weeks in a row for one goal.
    /// The running week only counts once reached.
    /// </summary>
    private static (List<(DateOnly, decimal)> Weeks, List<(DateOnly, decimal)> Streak) GoalTimelines(
        IReadOnlyCollection<Goal> goals, List<WorkoutSession> sessions, DateOnly today)
    {
        var reached = new List<DateOnly>();
        var streakPoints = new List<(DateOnly, decimal)>();
        foreach (var goal in goals)
        {
            var last = goal.EndDate is { } end && end < today ? end : today;
            var mine = sessions
                .Where(s => (goal.Type is null || s.Type == goal.Type) && s.Date <= last)
                .ToLookup(s => WorkoutStats.StartOfWeek(s.Date));
            var run = 0;
            DateOnly? previousWeek = null;
            for (var week = WorkoutStats.StartOfWeek(goal.StartDate); week <= WorkoutStats.StartOfWeek(last); week = week.AddDays(7))
            {
                var on = ReachedOn(goal, mine[week]);
                if (on is null)
                {
                    // A week still running (or partly before the goal) doesn't break the run.
                    var running = week == WorkoutStats.StartOfWeek(today);
                    if (!running && week >= goal.StartDate) run = 0;
                    continue;
                }
                reached.Add(on.Value);
                run = previousWeek is { } p && week.DayNumber - p.DayNumber == 7 ? run + 1 : 1;
                previousWeek = week;
                streakPoints.Add((on.Value, run));
            }
        }

        // Several goals: the timeline is the best run reached by each day.
        var best = 0m;
        var streak = new List<(DateOnly, decimal)>();
        foreach (var (day, run) in streakPoints.OrderBy(p => p.Item1))
        {
            if (run <= best) continue;
            best = run;
            streak.Add((day, run));
        }
        var weeks = reached.Order().Select((d, i) => (d, (decimal)(i + 1))).ToList();
        return (weeks, streak);
    }

    /// <summary>The day in the week the goal's target was reached, if it was.</summary>
    private static DateOnly? ReachedOn(Goal goal, IEnumerable<WorkoutSession> week)
    {
        var sofar = new List<WorkoutSession>();
        foreach (var day in week.GroupBy(s => s.Date).OrderBy(g => g.Key))
        {
            sofar.AddRange(day);
            if (GoalProgress.Measure(goal.Metric, sofar) >= goal.Target) return day.Key;
        }
        return null;
    }
}
