using FitTrack.Api.Challenges;
using FitTrack.Api.Data;
using FitTrack.Api.Goals;
using FitTrack.Api.Routines;

namespace FitTrack.Api.Workouts;

/// <summary>How one workout moved a weekly goal: its week before and after it, and the streak now.</summary>
/// <param name="JustReached">This workout took the week over the target.</param>
/// <param name="Streak">Weeks reached in a row up to now, with this workout.</param>
public record GoalImpact(
    Guid GoalId, GoalMetric Metric, RoutineType? Type, decimal Target, DateOnly WeekStart,
    decimal Before, decimal After, bool JustReached, int Streak);

/// <summary>How one workout moved the monthly challenge of its month.</summary>
public record ChallengeImpact(
    DateOnly Month, ChallengeMetric Metric, decimal Target, decimal Before, decimal After, bool JustCompleted);

/// <summary>Only what the workout moved: a goal or challenge it adds nothing to is left out.</summary>
public record WorkoutImpactResponse(List<GoalImpact> Goals, ChallengeImpact? Challenge);

/// <summary>
/// What a finished workout did for your goals and challenge, for the "Good job!" screen. Pure (no database, no
/// clock): each goal's week, and the challenge's month, is measured with and without the workout.
/// </summary>
public static class WorkoutImpact
{
    public static WorkoutImpactResponse Compute(
        WorkoutSession workout,
        IReadOnlyCollection<Goal> goals,
        MonthlyChallenge? challenge,
        IReadOnlyCollection<WorkoutSession> sessions,
        IReadOnlyCollection<DateOnly> moodDays,
        DateOnly today)
    {
        if (workout.InProgress) return new WorkoutImpactResponse([], null);

        var with = sessions.Where(s => !s.InProgress && s.Id != workout.Id).Append(workout).ToList();
        var without = with.Where(s => s.Id != workout.Id).ToList();
        var weekStart = WorkoutStats.StartOfWeek(workout.Date);

        var goalImpacts = new List<GoalImpact>();
        foreach (var goal in goals.OrderBy(g => g.CreatedAt))
        {
            // The goal must cover the workout: its type, and a day within the goal (from its first week on).
            if (goal.Type is { } type && type != workout.Type) continue;
            if (weekStart < WorkoutStats.StartOfWeek(goal.StartDate) || workout.Date > goal.EndDate) continue;

            var before = MeasureWeek(goal, without, weekStart);
            var after = MeasureWeek(goal, with, weekStart);
            if (after <= before) continue;

            goalImpacts.Add(new GoalImpact(
                goal.Id, goal.Metric, goal.Type, goal.Target, weekStart, before, after,
                before < goal.Target && after >= goal.Target,
                GoalProgress.Compute(goal, with, today).Streak));
        }

        ChallengeImpact? challengeImpact = null;
        if (challenge is not null && Challenges.Challenges.MonthOf(workout.Date) == challenge.Month)
        {
            var before = Challenges.Challenges.Progress(challenge, without, moodDays).Value;
            var after = Challenges.Challenges.Progress(challenge, with, moodDays).Value;
            if (after > before)
            {
                challengeImpact = new ChallengeImpact(
                    challenge.Month, challenge.Metric, challenge.Target, before, after,
                    before < challenge.Target && after >= challenge.Target);
            }
        }

        return new WorkoutImpactResponse(goalImpacts, challengeImpact);
    }

    private static decimal MeasureWeek(Goal goal, IEnumerable<WorkoutSession> sessions, DateOnly weekStart) =>
        GoalProgress.Measure(
            goal.Metric,
            sessions.Where(s =>
                (goal.Type is null || s.Type == goal.Type) &&
                WorkoutStats.StartOfWeek(s.Date) == weekStart &&
                (goal.EndDate is null || s.Date <= goal.EndDate)));
}
