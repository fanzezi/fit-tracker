using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Achievements;
using FitTrack.Api.Data;
using AchievementRules = FitTrack.Api.Achievements.Achievements;

namespace FitTrack.Api.Tests;

/// <summary>The achievement rules, without a database.</summary>
public class AchievementsTests
{
    private static readonly DateOnly Today = new(2026, 12, 22); // a Tuesday

    private static WorkoutSession Session(DateOnly date, RoutineType type = RoutineType.Gym, params (string Name, ItemTarget Actual)[] entries) =>
        new()
        {
            Name = $"{type} on {date}",
            Type = type,
            Date = date,
            CreatedAt = date.ToDateTime(TimeOnly.MinValue),
            Entries = entries.Select((e, i) => new SessionEntry { Name = e.Name, Position = i, Actual = e.Actual }).ToList(),
        };

    private static ItemTarget Lift(int sets, int reps, decimal kg) => new() { Sets = sets, Reps = reps, WeightKg = kg };
    private static ItemTarget Run(decimal km, decimal min) => new() { DistanceKm = km, DurationMinutes = min };

    private static List<Achievement> Compute(
        IEnumerable<WorkoutSession>? sessions = null,
        IEnumerable<DateOnly>? moods = null,
        IEnumerable<Goal>? goals = null,
        Dictionary<Guid, Guid>? programOfDay = null,
        Dictionary<Guid, int>? dayCounts = null) =>
        AchievementRules.Compute(new AchievementData(
            (sessions ?? []).ToList(), (moods ?? []).ToList(), (goals ?? []).ToList(),
            programOfDay ?? [], dayCounts ?? []), Today);

    private static Achievement Get(List<Achievement> all, AchievementMetric metric, decimal target) =>
        all.Single(a => a.Metric == metric && a.Target == target);

    [Fact]
    public void Nothing_logged_means_nothing_reached()
    {
        var all = Compute();
        Assert.Equal(AchievementRules.Catalog.Count, all.Count);
        Assert.True(all.Count >= 40);
        Assert.Equal(all.Count, all.Select(a => a.Key).Distinct().Count());
        Assert.All(all, a => Assert.Null(a.AchievedOn));
        Assert.All(all, a => Assert.Equal(0, a.Value));
        Assert.Contains(all, a => a.Key == "DistanceKm:42.2");
    }

    [Fact]
    public void Totals_and_streaks_remember_the_day_they_were_reached()
    {
        var sessions = Enumerable.Range(0, 10)
            .Select(i => Session(Today.AddDays(-20 + i), RoutineType.Running, ("Run", Run(5, 30))))
            .ToList();

        var all = Compute(sessions);

        Assert.Equal(Today.AddDays(-20), Get(all, AchievementMetric.Workouts, 1).AchievedOn);
        Assert.Equal(Today.AddDays(-11), Get(all, AchievementMetric.Workouts, 10).AchievedOn);
        Assert.Null(Get(all, AchievementMetric.Workouts, 25).AchievedOn);
        Assert.Equal(10, Get(all, AchievementMetric.Workouts, 25).Value);
        Assert.Equal(Today.AddDays(-19), Get(all, AchievementMetric.DistanceKm, 10).AchievedOn);
        Assert.Equal(Today.AddDays(-12), Get(all, AchievementMetric.DistanceKm, 42.2m).AchievedOn); // 45 km after nine runs
        Assert.Equal(Today.AddDays(-18), Get(all, AchievementMetric.StreakDays, 3).AchievedOn);
        Assert.Equal(Today.AddDays(-14), Get(all, AchievementMetric.StreakDays, 7).AchievedOn);
        Assert.Equal(10, Get(all, AchievementMetric.StreakDays, 14).Value);
        Assert.Null(Get(all, AchievementMetric.Minutes, 600).AchievedOn); // 300 minutes so far
        Assert.Equal(300, Get(all, AchievementMetric.Minutes, 600).Value);
    }

    [Fact]
    public void Weeks_in_a_row_count_weeks_with_any_workout()
    {
        // One workout every Wednesday for 4 weeks, then a week off, then one more.
        var dates = new[] { -27, -20, -13, -6 }.Select(d => Today.AddDays(d)).Append(Today.AddDays(8)).ToList();
        var all = Compute(dates.Select(d => Session(d)));
        Assert.Equal(Today.AddDays(-6), Get(all, AchievementMetric.ActiveWeeks, 4).AchievedOn);
        Assert.Equal(4, Get(all, AchievementMetric.ActiveWeeks, 12).Value);
    }

    [Fact]
    public void Variety_counts_types_and_differently_named_exercises()
    {
        var sessions = new[]
        {
            Session(Today.AddDays(-4), RoutineType.Gym, ("Bench press", Lift(3, 8, 60)), ("bench press ", Lift(1, 8, 60))),
            Session(Today.AddDays(-3), RoutineType.Yoga, ("Flow", new ItemTarget { DurationMinutes = 20 })),
            Session(Today.AddDays(-2), RoutineType.Running, ("Run", Run(5, 30))),
            Session(Today.AddDays(-1), RoutineType.Other, ("Swim", new ItemTarget { DurationMinutes = 30 })),
        };
        var all = Compute(sessions);
        Assert.Equal(Today.AddDays(-1), Get(all, AchievementMetric.WorkoutTypes, 4).AchievedOn);
        Assert.Equal(4, Get(all, AchievementMetric.Exercises, 10).Value); // "Bench press" twice is one exercise
    }

    [Fact]
    public void Records_count_only_beaten_bests_and_focus_counts_set_by_set_workouts()
    {
        var first = Session(Today.AddDays(-3), RoutineType.Gym, ("Squat", Lift(3, 5, 80)));
        var same = Session(Today.AddDays(-2), RoutineType.Gym, ("Squat", Lift(3, 5, 80)));
        var better = Session(Today.AddDays(-1), RoutineType.Gym, ("Squat", Lift(3, 5, 85)));
        better.Entries[0].Sets = [new SetLog { Reps = 5, WeightKg = 85 }];

        var all = Compute([first, same, better]);

        Assert.Equal(Today.AddDays(-1), Get(all, AchievementMetric.Records, 1).AchievedOn);
        Assert.Equal(Today.AddDays(-1), Get(all, AchievementMetric.FocusWorkouts, 1).AchievedOn);
        Assert.Equal(1, Get(all, AchievementMetric.FocusWorkouts, 10).Value);
    }

    [Fact]
    public void A_program_is_completed_when_every_day_was_done()
    {
        var (program, day1, day2) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        var a = Session(Today.AddDays(-5));
        a.ProgramDayId = day1;
        var again = Session(Today.AddDays(-4));
        again.ProgramDayId = day1; // the same day twice doesn't finish it
        var b = Session(Today.AddDays(-2));
        b.ProgramDayId = day2;

        var all = Compute([a, again, b],
            programOfDay: new() { [day1] = program, [day2] = program },
            dayCounts: new() { [program] = 2 });

        Assert.Equal(Today.AddDays(-5), Get(all, AchievementMetric.ProgramWorkouts, 1).AchievedOn);
        Assert.Equal(Today.AddDays(-2), Get(all, AchievementMetric.ProgramsCompleted, 1).AchievedOn);
    }

    [Fact]
    public void Goal_weeks_count_on_the_day_the_target_was_reached()
    {
        // Twice a week, from four weeks ago; reached in each of the 4 full weeks, on the second workout.
        var goal = new Goal { Metric = GoalMetric.Workouts, Target = 2, StartDate = Today.AddDays(-29) }; // a Monday
        var sessions = Enumerable.Range(0, 4)
            .SelectMany(w => new[] { Session(Today.AddDays(-29 + 7 * w)), Session(Today.AddDays(-27 + 7 * w)) })
            .ToList();

        var all = Compute(sessions, goals: [goal]);

        Assert.Equal(Today.AddDays(-27), Get(all, AchievementMetric.GoalWeeks, 1).AchievedOn);
        Assert.Equal(Today.AddDays(-6), Get(all, AchievementMetric.GoalStreak, 4).AchievedOn);
        Assert.Equal(4, Get(all, AchievementMetric.GoalWeeks, 10).Value);
    }

    [Fact]
    public void Mood_weekends_and_comebacks()
    {
        var moods = Enumerable.Range(0, 7).Select(i => Today.AddDays(-6 + i));
        var sessions = new[]
        {
            Session(new DateOnly(2026, 11, 20)),
            Session(new DateOnly(2026, 12, 19)), // a Saturday, after 29 days off: a comeback
            Session(new DateOnly(2026, 12, 20)), // and Sunday: a full weekend
        };

        var all = Compute(sessions, moods: moods);

        Assert.Equal(Today, Get(all, AchievementMetric.MoodStreak, 7).AchievedOn);
        Assert.Equal(7, Get(all, AchievementMetric.MoodDays, 30).Value);
        Assert.Equal(new DateOnly(2026, 12, 20), Get(all, AchievementMetric.Weekends, 1).AchievedOn);
        Assert.Equal(new DateOnly(2026, 12, 19), Get(all, AchievementMetric.Comebacks, 1).AchievedOn);
    }
}

[Collection("api")]
public class AchievementEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    [Fact]
    public async Task Achievements_need_a_signed_in_user() =>
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/api/achievements")).StatusCode);

    [Fact]
    public async Task New_ones_stay_new_until_marked_seen()
    {
        var client = await factory.CreateSignedInClientAsync();
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        await factory.WithDbAsync(async db =>
        {
            var user = db.Users.Single(u => u.DevKey == FitTrack.Api.Auth.DevLogin.TestUserKey);
            db.MoodEntries.Add(new MoodEntry { UserId = user.Id, Date = new DateOnly(2001, 3, 3), Score = 4 });
            return await db.SaveChangesAsync();
        });

        var url = $"/api/achievements?today={today:yyyy-MM-dd}";
        var first = (await client.GetFromJsonAsync<List<AchievementResponse>>(url, Json))!;
        var mood = first.Single(a => a.Key == "MoodDays:1");
        Assert.Equal(new DateOnly(2001, 3, 3), mood.AchievedOn);
        Assert.True(mood.IsNew);
        Assert.All(first.Where(a => a.AchievedOn is null), a => Assert.False(a.IsNew));

        var seen = await client.PostAsJsonAsync("/api/achievements/seen", new MarkSeenRequest(["MoodDays:1", "Nonsense:5"]));
        Assert.Equal(HttpStatusCode.NoContent, seen.StatusCode);
        await client.PostAsJsonAsync("/api/achievements/seen", new MarkSeenRequest(["MoodDays:1"])); // twice is fine

        var after = (await client.GetFromJsonAsync<List<AchievementResponse>>(url, Json))!;
        Assert.False(after.Single(a => a.Key == "MoodDays:1").IsNew);
    }
}
