using FitTrack.Api.Data;
using FitTrack.Api.Goals;

namespace FitTrack.Api.Tests;

public class GoalProgressTests
{
    // Mondays: 30 Nov, 7, 14 and 21 Dec 2026.
    private static readonly DateOnly Monday = new(2026, 12, 21);

    private static WorkoutSession Session(DateOnly date, RoutineType type = RoutineType.Gym, decimal? km = null, decimal? min = null) => new()
    {
        Name = "W", Type = type, Date = date,
        Entries = [new SessionEntry { Name = "E", Actual = new ItemTarget { DistanceKm = km, DurationMinutes = min } }],
    };

    private static Goal TwoDays(DateOnly start, DateOnly? end = null) =>
        new() { Metric = GoalMetric.Days, Target = 2, StartDate = start, EndDate = end };

    private static WorkoutSession[] TwoDaysIn(params DateOnly[] mondays) =>
        mondays.SelectMany(m => new[] { Session(m), Session(m.AddDays(6)) }).ToArray();

    [Fact]
    public void Days_counts_two_workouts_on_one_day_once_but_workouts_counts_both()
    {
        WorkoutSession[] sessions = [Session(Monday), Session(Monday)];
        Assert.Equal(1, GoalProgress.Compute(TwoDays(Monday), sessions, Monday).Current!.Value);

        var workouts = new Goal { Metric = GoalMetric.Workouts, Target = 2, StartDate = Monday };
        Assert.True(GoalProgress.Compute(workouts, sessions, Monday).Current!.Reached);
    }

    [Fact]
    public void Distance_and_minutes_only_count_the_chosen_type()
    {
        WorkoutSession[] sessions =
        [
            Session(Monday, RoutineType.Running, km: 5.5m, min: 30),
            Session(Monday, RoutineType.Other, km: 20, min: 60),
        ];
        var km = new Goal { Metric = GoalMetric.DistanceKm, Type = RoutineType.Running, Target = 15, StartDate = Monday };
        var minutes = new Goal { Metric = GoalMetric.Minutes, Target = 90, StartDate = Monday };

        Assert.Equal(5.5m, GoalProgress.Compute(km, sessions, Monday).Current!.Value);
        Assert.True(GoalProgress.Compute(minutes, sessions, Monday).Current!.Reached);
    }

    [Fact]
    public void The_running_week_adds_to_a_streak_but_does_not_break_it()
    {
        var goal = TwoDays(Monday.AddDays(-14));
        var before = TwoDaysIn(Monday.AddDays(-14), Monday.AddDays(-7));

        var open = GoalProgress.Compute(goal, before, Monday.AddDays(2));
        Assert.Equal((2, 2, 2), (open.Streak, open.WeeksReached, open.WeeksCounted));

        var reached = GoalProgress.Compute(goal, [.. before, .. TwoDaysIn(Monday)], Monday.AddDays(6));
        Assert.Equal((3, 3, 3), (reached.Streak, reached.WeeksReached, reached.WeeksCounted));
    }

    [Fact]
    public void A_missed_week_breaks_the_streak_and_the_best_one_is_kept()
    {
        var goal = TwoDays(Monday.AddDays(-28));
        var status = GoalProgress.Compute(goal, TwoDaysIn(Monday.AddDays(-28), Monday.AddDays(-21), Monday.AddDays(-7)), Monday);

        Assert.Equal((1, 2, 3, 4), (status.Streak, status.BestStreak, status.WeeksReached, status.WeeksCounted));
        Assert.Equal([true, true, false, true, false], status.Recent.Select(w => w.Reached));
    }

    [Fact]
    public void A_partial_first_week_counts_only_when_reached()
    {
        var goal = TwoDays(Monday.AddDays(-3)); // made on a Friday
        Assert.Equal(0, GoalProgress.Compute(goal, [], Monday).WeeksCounted);

        // Days earlier in that week count: it is "this week" since Monday.
        var reached = GoalProgress.Compute(goal, TwoDaysIn(Monday.AddDays(-7)), Monday);
        Assert.Equal((1, 1), (reached.Streak, reached.WeeksCounted));
    }

    [Fact]
    public void An_ended_goal_has_no_current_week_and_ignores_later_workouts()
    {
        var goal = TwoDays(Monday.AddDays(-14), end: Monday.AddDays(-1));
        var status = GoalProgress.Compute(goal, TwoDaysIn(Monday.AddDays(-14), Monday), Monday.AddDays(6));

        Assert.True(GoalProgress.HasEnded(goal, Monday));
        Assert.False(GoalProgress.HasEnded(goal, Monday.AddDays(-1))); // the last day still counts
        Assert.Null(status.Current);
        Assert.Equal((1, 2), (status.WeeksReached, status.WeeksCounted));
    }
}
