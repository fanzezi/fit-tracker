using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Goals;

namespace FitTrack.Api.Tests;

[Collection("api")]
public class GoalEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.UtcNow);
    private static readonly string Url = $"/api/goals?today={Today:yyyy-MM-dd}";

    private static async Task<GoalResponse> Create(HttpClient client, SaveGoalRequest request)
    {
        var response = await client.PostAsJsonAsync(Url, request, Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<GoalResponse>(Json))!;
    }

    [Fact]
    public async Task Goals_need_a_signed_in_user() =>
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync(Url)).StatusCode);

    [Fact]
    public async Task Create_list_change_and_delete()
    {
        var client = await factory.CreateSignedInClientAsync();
        var goal = await Create(client, new(GoalMetric.DistanceKm, RoutineType.Running, 12.5m, Today.AddDays(30)));
        Assert.Equal(Today, goal.StartDate);
        Assert.NotNull(goal.Status.Current);

        var put = await client.PutAsJsonAsync($"/api/goals/{goal.Id}?today={Today:yyyy-MM-dd}",
            new SaveGoalRequest(GoalMetric.Days, null, 4, null), Json);
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        var saved = (await client.GetFromJsonAsync<List<GoalResponse>>(Url, Json))!.Single(g => g.Id == goal.Id);
        Assert.Equal((GoalMetric.Days, null, 4m, null), (saved.Metric, saved.Type, saved.Target, saved.EndDate));

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/goals/{goal.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync($"/api/goals/{goal.Id}")).StatusCode);
    }

    [Fact]
    public async Task Progress_counts_finished_workouts_only()
    {
        var client = await factory.CreateSignedInClientAsync();
        var goal = await Create(client, new(GoalMetric.DistanceKm, RoutineType.Other, 10, null));

        await factory.WithDbAsync(async db =>
        {
            var userId = db.Goals.Single(g => g.Id == goal.Id).UserId;
            foreach (var inProgress in new[] { false, true })
            {
                db.WorkoutSessions.Add(new WorkoutSession
                {
                    UserId = userId, Name = "Walk", Type = RoutineType.Other, Date = Today, InProgress = inProgress,
                    Entries = [new SessionEntry { Name = "Walk", Actual = new ItemTarget { DistanceKm = 4 } }],
                });
            }
            await db.SaveChangesAsync();
            return 0;
        });

        try
        {
            var saved = (await client.GetFromJsonAsync<List<GoalResponse>>(Url, Json))!.Single(g => g.Id == goal.Id);
            Assert.Equal(4, saved.Status.Current!.Value);
        }
        finally
        {
            // Other test classes share this user, and only one workout can be in progress.
            await factory.WithDbAsync(async db =>
            {
                db.WorkoutSessions.RemoveRange(db.WorkoutSessions.Where(s => s.Name == "Walk"));
                return await db.SaveChangesAsync();
            });
        }
    }

    [Theory]
    [InlineData(GoalMetric.Days, null, 8, 0, "target")]
    [InlineData(GoalMetric.Days, null, 2.5, 0, "target")]
    [InlineData(GoalMetric.Workouts, null, 0, 0, "target")]
    [InlineData(GoalMetric.DistanceKm, null, 1.234, 0, "target")]
    [InlineData(GoalMetric.DistanceKm, RoutineType.Gym, 10, 0, "type")]
    [InlineData(GoalMetric.Days, null, 3, -1, "endDate")]
    [InlineData(GoalMetric.Days, null, 3, 3000, "endDate")]
    public async Task Bad_goals_are_refused(GoalMetric metric, RoutineType? type, double target, int endsInDays, string key)
    {
        var client = await factory.CreateSignedInClientAsync();
        var response = await client.PostAsJsonAsync(Url, new SaveGoalRequest(metric, type, (decimal)target, Today.AddDays(endsInDays)), Json);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(key, Assert.Single(problem.GetProperty("errors").EnumerateObject()).Name);
    }

    [Fact]
    public async Task Someone_elses_goal_cannot_be_seen_changed_or_deleted()
    {
        var client = await factory.CreateSignedInClientAsync();
        var theirs = new Goal
        {
            User = new User { DisplayName = "Stranger" }, Metric = GoalMetric.Days, Target = 3, StartDate = Today,
        };
        await factory.WithDbAsync(async db =>
        {
            db.Goals.Add(theirs);
            return await db.SaveChangesAsync();
        });

        Assert.DoesNotContain((await client.GetFromJsonAsync<List<GoalResponse>>(Url, Json))!, g => g.Id == theirs.Id);
        var change = new SaveGoalRequest(GoalMetric.Days, null, 1, null);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PutAsJsonAsync($"/api/goals/{theirs.Id}", change, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync($"/api/goals/{theirs.Id}")).StatusCode);
    }

    [Fact]
    public async Task An_ended_goal_can_still_be_corrected_without_moving_its_end_date()
    {
        var client = await factory.CreateSignedInClientAsync();
        var goal = await Create(client, new(GoalMetric.Days, null, 3, null));
        var end = Today.AddDays(-3);
        await factory.WithDbAsync(async db =>
        {
            var g = db.Goals.Single(x => x.Id == goal.Id);
            g.StartDate = Today.AddDays(-20);
            g.EndDate = end;
            return await db.SaveChangesAsync();
        });

        var response = await client.PutAsJsonAsync($"/api/goals/{goal.Id}", new SaveGoalRequest(GoalMetric.Days, null, 2, end), Json);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True((await response.Content.ReadFromJsonAsync<GoalResponse>(Json))!.Ended);
    }
}
