using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Achievements;
using FitTrack.Api.Challenges;
using FitTrack.Api.Data;
using ChallengeRules = FitTrack.Api.Challenges.Challenges;

namespace FitTrack.Api.Tests;

/// <summary>The challenge rules, without a database.</summary>
public class ChallengesTests
{
    private static readonly DateOnly Today = new(2026, 12, 22);
    private static readonly DateOnly December = new(2026, 12, 1);

    private static WorkoutSession Session(DateOnly date, decimal km = 0, decimal minutes = 0) => new()
    {
        Name = "Workout",
        Type = RoutineType.Running,
        Date = date,
        Entries = [new SessionEntry { Name = "Run", Actual = new ItemTarget { DistanceKm = km > 0 ? km : null, DurationMinutes = minutes > 0 ? minutes : null } }],
    };

    private static MonthlyChallenge Challenge(ChallengeMetric metric, decimal target) =>
        new() { Month = December, Metric = metric, Target = target };

    [Fact]
    public void Progress_counts_only_this_month_and_remembers_the_day_it_was_done()
    {
        var sessions = new[]
        {
            Session(new DateOnly(2026, 11, 30), km: 50), // November: doesn't count
            Session(new DateOnly(2026, 12, 2), km: 8),
            Session(new DateOnly(2026, 12, 2), km: 4),
            Session(new DateOnly(2026, 12, 9), km: 10),
            Session(new DateOnly(2026, 12, 20), km: 6),
            new WorkoutSession { Name = "Running now", Type = RoutineType.Running, Date = Today, InProgress = true,
                Entries = [new SessionEntry { Name = "Run", Actual = new ItemTarget { DistanceKm = 99 } }] },
        };

        var distance = ChallengeRules.Progress(Challenge(ChallengeMetric.DistanceKm, 20), sessions, []);
        Assert.Equal(28, distance.Value);
        Assert.Equal(new DateOnly(2026, 12, 9), distance.CompletedOn);

        var days = ChallengeRules.Progress(Challenge(ChallengeMetric.ActiveDays, 4), sessions, []);
        Assert.Equal(3, days.Value); // two workouts on the 2nd are one day
        Assert.Null(days.CompletedOn);

        var moods = ChallengeRules.Progress(Challenge(ChallengeMetric.MoodDays, 2), [],
            [new DateOnly(2026, 11, 30), new DateOnly(2026, 12, 5), new DateOnly(2026, 12, 6)]);
        Assert.Equal(new ChallengeProgress(2, new DateOnly(2026, 12, 6)), moods);
    }

    [Fact]
    public void Someone_new_gets_starter_suggestions_for_every_kind()
    {
        var suggestions = ChallengeRules.Suggest([], [], Today);
        Assert.Equal(Enum.GetValues<ChallengeMetric>().Length, suggestions.Count);
        Assert.All(suggestions, s => Assert.Equal(SuggestionBasis.Starter, s.Basis));
        Assert.Equal(8, suggestions.Single(s => s.Metric == ChallengeMetric.Workouts).Target);
    }

    [Fact]
    public void Suggestions_aim_a_bit_above_your_recent_pace_and_come_first()
    {
        // A 5 km, 30 minute run every day for the last 30 days (22 Nov to 21 Dec), and not yet today:
        // 30 in 31 days, so 30 in December's 31 days, +10%.
        var sessions = Enumerable.Range(1, 30).Select(i => Session(Today.AddDays(-i), km: 5, minutes: 30)).ToList();

        var suggestions = ChallengeRules.Suggest(sessions, [], Today);
        var workouts = suggestions.Single(s => s.Metric == ChallengeMetric.Workouts);
        Assert.Equal(SuggestionBasis.YourMonths, workouts.Basis);
        Assert.Equal(33, workouts.Target);
        Assert.Equal(31, suggestions.Single(s => s.Metric == ChallengeMetric.ActiveDays).Target);  // 33 is more than December has
        Assert.Equal(165, suggestions.Single(s => s.Metric == ChallengeMetric.DistanceKm).Target); // 150 km +10%
        Assert.Equal(990, suggestions.Single(s => s.Metric == ChallengeMetric.Minutes).Target);    // 900 min +10%
        Assert.Equal(SuggestionBasis.Starter, suggestions.Single(s => s.Metric == ChallengeMetric.VolumeKg).Basis); // never lifted
        Assert.Equal(SuggestionBasis.Starter, suggestions.Single(s => s.Metric == ChallengeMetric.MoodDays).Basis);
        Assert.Equal(SuggestionBasis.Starter, suggestions[^1].Basis); // yours first
    }

    [Fact]
    public void Suggestions_only_count_the_last_three_months_and_need_two_weeks_of_history()
    {
        // Lots of running a year ago doesn't count; one run in the window is what's left: 1 in 113 days.
        var sessions = Enumerable.Range(0, 50).Select(i => Session(new DateOnly(2025, 6, 1).AddDays(i), km: 10))
            .Append(Session(new DateOnly(2026, 12, 1), km: 10))
            .ToList();
        Assert.Equal(1, ChallengeRules.Suggest(sessions, [], Today).Single(s => s.Metric == ChallengeMetric.Workouts).Target);

        // Started 5 days ago: too early to tell.
        var newcomer = Enumerable.Range(0, 5).Select(i => Session(Today.AddDays(-i), km: 5)).ToList();
        Assert.All(ChallengeRules.Suggest(newcomer, [], Today), s => Assert.Equal(SuggestionBasis.Starter, s.Basis));
    }

    [Fact]
    public void Day_counts_never_go_above_the_days_in_the_month()
    {
        var moods = Enumerable.Range(0, 34).Select(i => new DateOnly(2026, 1, 1).AddDays(i)).ToList(); // every day since 1 January
        var february = ChallengeRules.Suggest([], moods, new DateOnly(2026, 2, 3));
        Assert.Equal(28, february.Single(s => s.Metric == ChallengeMetric.MoodDays).Target);
        Assert.Equal((1m, 28m, true, "days"), ChallengeRules.Limits(ChallengeMetric.MoodDays, new DateOnly(2026, 2, 1)));
    }

    [Theory]
    [InlineData(1, true)]
    [InlineData(7, true)]
    [InlineData(8, false)]
    [InlineData(31, false)]
    public void A_challenge_can_be_changed_until_the_seventh(int day, bool canChange) =>
        Assert.Equal(canChange, ChallengeRules.CanChange(new DateOnly(2026, 12, day)));
}

[Collection("api")]
public class ChallengeEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    // The API keeps "today" within a day of the real date, so these use the real date.
    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.UtcNow);
    private static readonly string Url = $"/api/challenges?today={Today:yyyy-MM-dd}";
    private static readonly string CurrentUrl = $"/api/challenges/current?today={Today:yyyy-MM-dd}";

    [Fact]
    public async Task Challenges_need_a_signed_in_user() =>
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync(Url)).StatusCode);

    [Fact]
    public async Task Pick_a_challenge_see_its_progress_and_have_it_celebrated()
    {
        var client = await factory.CreateNewUserClientAsync($"Challenger {Guid.NewGuid():N}");

        var empty = (await client.GetFromJsonAsync<ChallengesResponse>(Url, Json))!;
        Assert.Null(empty.Current);
        Assert.Equal(new DateOnly(Today.Year, Today.Month, 1), empty.Month);
        Assert.Equal(6, empty.Suggestions.Count);
        Assert.Equal(Today.Day <= 7, empty.CanChange);

        var picked = await client.PutAsJsonAsync(CurrentUrl, new SaveChallengeRequest(ChallengeMetric.MoodDays, 1), Json);
        Assert.Equal(HttpStatusCode.OK, picked.StatusCode);
        var body = (await picked.Content.ReadFromJsonAsync<ChallengesResponse>(Json))!;
        Assert.Equal(new ChallengeResponse(empty.Month, ChallengeMetric.MoodDays, 1, 0, null), body.Current);

        // Log today's mood: done, and it shows up as a new achievement.
        await client.PutAsJsonAsync($"/api/mood/{Today:yyyy-MM-dd}", new { score = 4, note = (string?)null });
        var current = (await client.GetFromJsonAsync<ChallengesResponse>(Url, Json))!.Current!;
        Assert.Equal(Today, current.CompletedOn);

        var achievements = (await client.GetFromJsonAsync<List<AchievementResponse>>($"/api/achievements?today={Today:yyyy-MM-dd}", Json))!;
        var badge = achievements.Single(a => a.Metric == AchievementMetric.Challenge);
        Assert.Equal($"Challenge:{Today:yyyy-MM}", badge.Key);
        Assert.Equal((empty.Month, ChallengeMetric.MoodDays, true), (badge.Month!.Value, badge.Challenge!.Value, badge.IsNew));

        await client.PostAsJsonAsync("/api/achievements/seen", new MarkSeenRequest([badge.Key]));
        achievements = (await client.GetFromJsonAsync<List<AchievementResponse>>($"/api/achievements?today={Today:yyyy-MM-dd}", Json))!;
        Assert.False(achievements.Single(a => a.Key == badge.Key).IsNew);
    }

    [Fact]
    public async Task Picking_again_or_removing_only_works_until_the_seventh()
    {
        var client = await factory.CreateNewUserClientAsync($"Changer {Guid.NewGuid():N}");
        await client.PutAsJsonAsync(CurrentUrl, new SaveChallengeRequest(ChallengeMetric.Workouts, 10), Json);

        var again = await client.PutAsJsonAsync(CurrentUrl, new SaveChallengeRequest(ChallengeMetric.Workouts, 12), Json);
        var remove = await client.DeleteAsync(CurrentUrl);
        if (ChallengeRules.CanChange(Today))
        {
            Assert.Equal(HttpStatusCode.OK, again.StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, remove.StatusCode);
        }
        else
        {
            Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, remove.StatusCode);
            Assert.Equal(10, (await client.GetFromJsonAsync<ChallengesResponse>(Url, Json))!.Current!.Target);
        }
    }

    [Fact]
    public async Task Targets_are_checked()
    {
        var client = await factory.CreateNewUserClientAsync($"Checker {Guid.NewGuid():N}");
        async Task<string> Error(ChallengeMetric metric, decimal target)
        {
            var response = await client.PutAsJsonAsync(CurrentUrl, new SaveChallengeRequest(metric, target), Json);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors").GetProperty("target")[0].GetString()!;
        }

        Assert.Equal("Enter 1–100 workouts.", await Error(ChallengeMetric.Workouts, 0));
        Assert.Equal("Enter a whole number.", await Error(ChallengeMetric.Workouts, 2.5m));
        Assert.Equal($"Enter 1–{DateTime.DaysInMonth(Today.Year, Today.Month)} days.", await Error(ChallengeMetric.MoodDays, 40));
        Assert.Equal("Use at most 2 decimals.", await Error(ChallengeMetric.DistanceKm, 10.555m));
        Assert.Null((await client.GetFromJsonAsync<ChallengesResponse>(Url, Json))!.Current);
    }
}
