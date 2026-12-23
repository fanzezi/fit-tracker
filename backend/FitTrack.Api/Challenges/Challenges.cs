using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Workouts;

namespace FitTrack.Api.Challenges;

/// <summary>Where a suggested target comes from.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<SuggestionBasis>))]
public enum SuggestionBasis
{
    /// <summary>A bit more than your recent pace.</summary>
    YourMonths,
    /// <summary>No history for this yet: a friendly first target.</summary>
    Starter,
}

public record ChallengeSuggestion(ChallengeMetric Metric, decimal Target, SuggestionBasis Basis);

/// <param name="Value">How far along (for the current month: so far).</param>
/// <param name="CompletedOn">The day the target was reached, or null.</param>
public record ChallengeProgress(decimal Value, DateOnly? CompletedOn);

/// <summary>
/// Monthly challenges: limits, progress and suggestions. Pure (no database, no clock) so it is easy to test.
/// </summary>
public static class Challenges
{
    /// <summary>A challenge can be changed or removed up to and including this day of its month.</summary>
    public const int LastChangeDay = 7;

    /// <summary>Suggestions look at this many full months before the current one, plus the current one so far.</summary>
    public const int MonthsLookedAt = 3;

    /// <summary>With less history than this, the pace says too little: starter targets instead.</summary>
    public const int MinDaysOfHistory = 14;

    /// <summary>Suggestions aim this much above your pace.</summary>
    public const decimal Stretch = 1.1m;

    public static DateOnly MonthOf(DateOnly day) => new(day.Year, day.Month, 1);

    public static int DaysIn(DateOnly month) => DateTime.DaysInMonth(month.Year, month.Month);

    public static DateOnly LastDayOf(DateOnly month) => month.AddDays(DaysIn(month) - 1);

    public static bool CanChange(DateOnly today) => today.Day <= LastChangeDay;

    /// <summary>What a target may be, per metric. Counts of days can't be more than the month has.</summary>
    public static (decimal Min, decimal Max, bool Whole, string Unit) Limits(ChallengeMetric metric, DateOnly month) => metric switch
    {
        ChallengeMetric.Workouts => (1, 100, true, "workouts"),
        ChallengeMetric.ActiveDays => (1, DaysIn(month), true, "days"),
        ChallengeMetric.MoodDays => (1, DaysIn(month), true, "days"),
        ChallengeMetric.DistanceKm => (1, 2_000, false, "km"),
        ChallengeMetric.Minutes => (10, 10_000, true, "minutes"),
        ChallengeMetric.VolumeKg => (100, 10_000_000, true, "kg"),
        _ => throw new ArgumentOutOfRangeException(nameof(metric)),
    };

    /// <summary>A target nobody can miss on day one: what someone new is offered.</summary>
    private static decimal Starter(ChallengeMetric metric) => metric switch
    {
        ChallengeMetric.Workouts => 8,
        ChallengeMetric.ActiveDays => 10,
        ChallengeMetric.DistanceKm => 20,
        ChallengeMetric.Minutes => 300,
        ChallengeMetric.VolumeKg => 10_000,
        ChallengeMetric.MoodDays => 20,
        _ => throw new ArgumentOutOfRangeException(nameof(metric)),
    };

    /// <summary>How much of a metric these workouts and mood days add up to.</summary>
    public static decimal Measure(ChallengeMetric metric, IEnumerable<WorkoutSession> sessions, IEnumerable<DateOnly> moodDays) =>
        metric switch
        {
            ChallengeMetric.Workouts => sessions.Count(),
            ChallengeMetric.ActiveDays => sessions.Select(s => s.Date).Distinct().Count(),
            ChallengeMetric.DistanceKm => sessions.Sum(s => s.Entries.Sum(e => e.Actual.DistanceKm ?? 0)),
            ChallengeMetric.Minutes => sessions.Sum(s => s.Entries.Sum(e => e.Actual.DurationMinutes ?? 0)),
            ChallengeMetric.VolumeKg => sessions.Sum(s => s.Entries.Sum(WorkoutMath.VolumeKg)),
            ChallengeMetric.MoodDays => moodDays.Distinct().Count(),
            _ => throw new ArgumentOutOfRangeException(nameof(metric)),
        };

    /// <summary>Progress in a challenge's month, and the day the target was reached (replayed day by day).</summary>
    public static ChallengeProgress Progress(
        MonthlyChallenge challenge, IEnumerable<WorkoutSession> sessions, IEnumerable<DateOnly> moodDays)
    {
        var last = LastDayOf(challenge.Month);
        var inMonth = sessions.Where(s => !s.InProgress && s.Date >= challenge.Month && s.Date <= last).ToList();
        var moods = moodDays.Where(d => d >= challenge.Month && d <= last).Distinct().ToList();

        DateOnly? completedOn = null;
        var days = inMonth.Select(s => s.Date).Concat(moods).Distinct().Order();
        foreach (var day in days)
        {
            if (Measure(challenge.Metric, inMonth.Where(s => s.Date <= day), moods.Where(d => d <= day)) >= challenge.Target)
            {
                completedOn = day;
                break;
            }
        }
        return new ChallengeProgress(Measure(challenge.Metric, inMonth, moods), completedOn);
    }

    /// <summary>
    /// One suggestion per metric for the month of <paramref name="today"/>: your pace lately (the last full months and
    /// this one so far, from the day you started logging that) as a month, plus a bit. With too little history, a
    /// starter target. Yours come first.
    /// </summary>
    public static List<ChallengeSuggestion> Suggest(
        IReadOnlyCollection<WorkoutSession> sessions, IReadOnlyCollection<DateOnly> moodDays, DateOnly today)
    {
        var month = MonthOf(today);
        var windowStart = month.AddMonths(-MonthsLookedAt);
        var finished = sessions.Where(s => !s.InProgress && s.Date <= today).ToList();
        var moods = moodDays.Where(d => d <= today).ToList();
        DateOnly? firstWorkout = finished.Count > 0 ? finished.Min(s => s.Date) : null;
        DateOnly? firstMood = moods.Count > 0 ? moods.Min() : null;

        var suggestions = new List<ChallengeSuggestion>();
        foreach (var metric in Enum.GetValues<ChallengeMetric>())
        {
            var (min, max, _, _) = Limits(metric, month);
            var first = metric == ChallengeMetric.MoodDays ? firstMood : firstWorkout;
            var from = first is { } f && f > windowStart ? f : windowStart;
            var days = today.DayNumber - from.DayNumber + 1;

            var total = first is null ? 0 : Measure(metric, finished.Where(s => s.Date >= from), moods.Where(d => d >= from));
            if (days < MinDaysOfHistory || total <= 0)
            {
                suggestions.Add(new ChallengeSuggestion(metric, Math.Min(Starter(metric), max), SuggestionBasis.Starter));
                continue;
            }

            // Multiply before dividing, so a steady pace gives round numbers.
            var perMonth = total * DaysIn(month) / days;
            suggestions.Add(new ChallengeSuggestion(metric, Math.Clamp(Nice(metric, perMonth * Stretch), min, max), SuggestionBasis.YourMonths));
        }
        return suggestions.OrderBy(s => s.Basis).ToList(); // stable: metric order within each
    }

    /// <summary>Rounded up to a number that reads well: whole counts, 5 km, half hours, 500 or 1,000 kg.</summary>
    private static decimal Nice(ChallengeMetric metric, decimal value)
    {
        static decimal Up(decimal v, decimal step) => Math.Ceiling(v / step) * step;
        return metric switch
        {
            ChallengeMetric.DistanceKm => value < 20 ? Up(value, 1) : Up(value, 5),
            ChallengeMetric.Minutes => Up(value, 30),
            ChallengeMetric.VolumeKg => value < 5_000 ? Up(value, 500) : Up(value, 1_000),
            _ => Math.Ceiling(value),
        };
    }
}
