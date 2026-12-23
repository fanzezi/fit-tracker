using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Data;
using FitTrack.Api.Routines;
using Microsoft.AspNetCore.Mvc;

namespace FitTrack.Api.Tests;

[Collection("api")]
public class RoutineEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    private static SaveRoutineRequest PushDay(string name = "Push day") => new(
        name,
        RoutineType.Gym,
        "Chest, shoulders, triceps",
        [
            new SaveRoutineItem("Bench press", new TargetDto(Sets: 4, Reps: 8, WeightKg: 60)),
            new SaveRoutineItem("Overhead press", new TargetDto(Sets: 3, Reps: 10)),
        ]);

    private static async Task<RoutineDetail> CreateAsync(HttpClient client, SaveRoutineRequest request)
    {
        var response = await client.PostAsJsonAsync("/api/routines", request, Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<RoutineDetail>(Json))!;
    }

    [Fact]
    public async Task Requires_sign_in()
    {
        var anonymous = factory.CreateClient();
        var response = await anonymous.GetAsync("/api/routines");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Create_then_read_back()
    {
        var client = await factory.CreateSignedInClientAsync();

        var created = await CreateAsync(client, PushDay());

        Assert.Equal("Push day", created.Name);
        Assert.Equal(RoutineType.Gym, created.Type);
        Assert.Equal(["Bench press", "Overhead press"], created.Items.Select(i => i.Name));
        Assert.Equal(60, created.Items[0].Target.WeightKg);
        Assert.Null(created.Items[1].Target.WeightKg);

        var fetched = await client.GetFromJsonAsync<RoutineDetail>($"/api/routines/{created.Id}", Json);
        Assert.Equal(created.Items.Select(i => i.Name), fetched!.Items.Select(i => i.Name));

        var list = await client.GetFromJsonAsync<List<RoutineSummary>>("/api/routines", Json);
        var summary = Assert.Single(list!, r => r.Id == created.Id);
        Assert.Equal(2, summary.ItemCount);
    }

    [Fact]
    public async Task Type_is_sent_as_a_string()
    {
        var client = await factory.CreateSignedInClientAsync();
        var created = await CreateAsync(client, PushDay());

        var raw = await client.GetStringAsync($"/api/routines/{created.Id}");
        Assert.Contains("\"type\":\"Gym\"", raw);
    }

    [Fact]
    public async Task Update_replaces_name_and_exercises_in_order()
    {
        var client = await factory.CreateSignedInClientAsync();
        var created = await CreateAsync(client, PushDay());

        var update = new SaveRoutineRequest(
            "  Morning flow  ",
            RoutineType.Yoga,
            null,
            [
                new SaveRoutineItem("Child's pose", new TargetDto(DurationMinutes: 1)),
                new SaveRoutineItem("Downward dog", new TargetDto(DurationMinutes: 0.5m)),
                new SaveRoutineItem("Warrior II", new TargetDto(DurationMinutes: 2)),
            ]);
        var response = await client.PutAsJsonAsync($"/api/routines/{created.Id}", update, Json);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var fetched = await client.GetFromJsonAsync<RoutineDetail>($"/api/routines/{created.Id}", Json);
        Assert.Equal("Morning flow", fetched!.Name); // trimmed
        Assert.Equal(RoutineType.Yoga, fetched.Type);
        Assert.Null(fetched.Notes);
        Assert.Equal(["Child's pose", "Downward dog", "Warrior II"], fetched.Items.Select(i => i.Name));
        Assert.Equal(0.5m, fetched.Items[1].Target.DurationMinutes);
        Assert.True(fetched.UpdatedAt > created.UpdatedAt);
    }

    [Fact]
    public async Task Delete_removes_the_routine()
    {
        var client = await factory.CreateSignedInClientAsync();
        var created = await CreateAsync(client, PushDay());

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/routines/{created.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/routines/{created.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync($"/api/routines/{created.Id}")).StatusCode);
    }

    [Fact]
    public async Task Other_users_routines_are_invisible()
    {
        var client = await factory.CreateSignedInClientAsync();

        var strangersRoutineId = await factory.WithDbAsync(async db =>
        {
            var stranger = new User { DisplayName = "Stranger" };
            var routine = new Routine { Name = "Secret plan", Type = RoutineType.Running, User = stranger };
            db.Routines.Add(routine);
            await db.SaveChangesAsync();
            return routine.Id;
        });

        var list = await client.GetFromJsonAsync<List<RoutineSummary>>("/api/routines", Json);
        Assert.DoesNotContain(list!, r => r.Id == strangersRoutineId);

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/routines/{strangersRoutineId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await client.PutAsJsonAsync($"/api/routines/{strangersRoutineId}", PushDay("Hijacked"), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync($"/api/routines/{strangersRoutineId}")).StatusCode);

        var stillThere = await factory.WithDbAsync(async db => (await db.Routines.FindAsync(strangersRoutineId))!.Name);
        Assert.Equal("Secret plan", stillThere);
    }

    public static TheoryData<SaveRoutineRequest, string> InvalidRequests => new()
    {
        { new SaveRoutineRequest("", RoutineType.Gym, null, []), "name" },
        { new SaveRoutineRequest(new string('x', 101), RoutineType.Gym, null, []), "name" },
        { new SaveRoutineRequest("Legs", RoutineType.Gym, null, [new SaveRoutineItem("Squat", new TargetDto(Sets: 3))]), "items[0].target.reps" },
        { new SaveRoutineRequest("Legs", RoutineType.Gym, null, [new SaveRoutineItem("", new TargetDto(Sets: 3, Reps: 5))]), "items[0].name" },
        { new SaveRoutineRequest("Legs", RoutineType.Gym, null, [new SaveRoutineItem("Squat", new TargetDto(Sets: 0, Reps: 5))]), "items[0].target.sets" },
        { new SaveRoutineRequest("Flow", RoutineType.Yoga, null, [new SaveRoutineItem("Plank", new TargetDto(Sets: 3, DurationMinutes: 1))]), "items[0].target.sets" },
        { new SaveRoutineRequest("Flow", RoutineType.Yoga, null, [new SaveRoutineItem("Plank", new TargetDto())]), "items[0].target.durationMinutes" },
        { new SaveRoutineRequest("5k", RoutineType.Running, null, [new SaveRoutineItem("Run", new TargetDto())]), "items[0].target" },
        { new SaveRoutineRequest("5k", RoutineType.Running, null, [new SaveRoutineItem("Run", new TargetDto(DistanceKm: 5, Reps: 2))]), "items[0].target.reps" },
    };

    [Theory]
    [MemberData(nameof(InvalidRequests))]
    public async Task Invalid_routines_are_rejected_with_field_errors(SaveRoutineRequest request, string expectedErrorKey)
    {
        var client = await factory.CreateSignedInClientAsync();

        var response = await client.PostAsJsonAsync("/api/routines", request, Json);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>(Json);
        Assert.Contains(expectedErrorKey, problem!.Errors.Keys);
    }

    [Fact]
    public async Task Too_many_exercises_are_rejected()
    {
        var client = await factory.CreateSignedInClientAsync();
        var items = Enumerable.Range(1, 51)
            .Select(i => new SaveRoutineItem($"Lap {i}", new TargetDto(DistanceKm: 0.4m)))
            .ToList();

        var response = await client.PostAsJsonAsync("/api/routines", new SaveRoutineRequest("Track", RoutineType.Running, null, items), Json);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Unknown_type_is_rejected()
    {
        var client = await factory.CreateSignedInClientAsync();

        var response = await client.PostAsync("/api/routines",
            JsonContent.Create(new { name = "Mystery", type = "Pilates", items = Array.Empty<object>() }));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
