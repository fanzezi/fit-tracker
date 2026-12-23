using System.Net;
using System.Net.Http.Json;
using FitTrack.Api.Data;
using FitTrack.Api.Mood;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Tests;

/// <summary>
/// All tests share one database and test user, so each test uses its own dates
/// (mostly in 2025) to stay independent.
/// </summary>
[Collection("api")]
public class MoodEndpointsTests(ApiFactory factory)
{
    private static string Url(DateOnly date) => $"/api/mood/{date:yyyy-MM-dd}";

    private static async Task<HttpResponseMessage> Put(HttpClient client, DateOnly date, int score, string? note = null) =>
        await client.PutAsJsonAsync(Url(date), new SaveMoodRequest(score, note));

    [Fact]
    public async Task Requires_sign_in()
    {
        var response = await factory.CreateClient().GetAsync("/api/mood");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task First_put_creates_and_second_put_replaces()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2025, 1, 10);

        var first = await Put(client, day, 2, "Rough night");
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);

        var second = await Put(client, day, 4, "  Better after a run  ");
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);

        var entry = await client.GetFromJsonAsync<MoodEntryResponse>(Url(day));
        Assert.Equal(4, entry!.Score);
        Assert.Equal("Better after a run", entry.Note); // trimmed
        Assert.Equal(day, entry.Date);

        var count = await factory.WithDbAsync(db => db.MoodEntries.CountAsync(m => m.Date == day));
        Assert.Equal(1, count);
    }

    [Fact]
    public async Task Blank_note_is_stored_as_null()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2025, 1, 11);

        await Put(client, day, 3, "   ");

        var entry = await client.GetFromJsonAsync<MoodEntryResponse>(Url(day));
        Assert.Null(entry!.Note);
    }

    [Fact]
    public async Task Missing_day_is_404()
    {
        var client = await factory.CreateSignedInClientAsync();
        var response = await client.GetAsync(Url(new DateOnly(2025, 1, 12)));
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    public static TheoryData<string, int, string?, string> InvalidRequests => new()
    {
        { "2025-02-01", 0, null, "score" },
        { "2025-02-01", 6, null, "score" },
        { "2025-02-01", 3, new string('x', 501), "note" },
        { DateOnly.FromDateTime(DateTime.UtcNow).AddDays(5).ToString("yyyy-MM-dd"), 3, null, "date" },
        { "1999-12-31", 3, null, "date" },
    };

    [Theory]
    [MemberData(nameof(InvalidRequests))]
    public async Task Invalid_entries_are_rejected(string date, int score, string? note, string expectedKey)
    {
        var client = await factory.CreateSignedInClientAsync();

        var response = await client.PutAsJsonAsync($"/api/mood/{date}", new SaveMoodRequest(score, note));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        Assert.Contains(expectedKey, problem!.Errors.Keys);
    }

    [Fact]
    public async Task Malformed_date_is_400()
    {
        var client = await factory.CreateSignedInClientAsync();
        var response = await client.PutAsJsonAsync("/api/mood/2025-13-45", new SaveMoodRequest(3, null));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Tomorrow_utc_is_allowed_for_time_zones_ahead_of_utc()
    {
        var client = await factory.CreateSignedInClientAsync();
        var tomorrowUtc = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1);

        var response = await Put(client, tomorrowUtc, 5);

        Assert.True(response.IsSuccessStatusCode);
        await client.DeleteAsync(Url(tomorrowUtc)); // don't leave a "today" entry for other tests
    }

    [Fact]
    public async Task List_returns_the_range_newest_first()
    {
        var client = await factory.CreateSignedInClientAsync();
        await Put(client, new DateOnly(2025, 3, 1), 1);
        await Put(client, new DateOnly(2025, 3, 2), 2);
        await Put(client, new DateOnly(2025, 3, 3), 3);
        await Put(client, new DateOnly(2025, 3, 4), 4);

        var list = await client.GetFromJsonAsync<List<MoodEntryResponse>>("/api/mood?from=2025-03-02&to=2025-03-03");

        Assert.Equal([new DateOnly(2025, 3, 3), new DateOnly(2025, 3, 2)], list!.Select(e => e.Date));
    }

    [Theory]
    [InlineData("from=2025-03-05&to=2025-03-01")] // backwards
    [InlineData("from=2023-01-01&to=2025-01-01")] // longer than a year
    public async Task Invalid_ranges_are_rejected(string query)
    {
        var client = await factory.CreateSignedInClientAsync();
        var response = await client.GetAsync($"/api/mood?{query}");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Delete_removes_the_entry()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2025, 4, 1);
        await Put(client, day, 3);

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync(Url(day))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(Url(day))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync(Url(day))).StatusCode);
    }

    [Fact]
    public async Task Other_users_entries_are_invisible()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2025, 5, 1);

        await factory.WithDbAsync(async db =>
        {
            var stranger = new User { DisplayName = "Stranger" };
            db.MoodEntries.Add(new MoodEntry { User = stranger, Date = day, Score = 1, Note = "Private" });
            return await db.SaveChangesAsync();
        });

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(Url(day))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync(Url(day))).StatusCode);
        var list = await client.GetFromJsonAsync<List<MoodEntryResponse>>("/api/mood?from=2025-05-01&to=2025-05-01");
        Assert.Empty(list!);

        // Logging my own mood for the same day doesn't touch theirs.
        Assert.Equal(HttpStatusCode.Created, (await Put(client, day, 5)).StatusCode);
        var notes = await factory.WithDbAsync(db =>
            db.MoodEntries.Where(m => m.Date == day).OrderBy(m => m.Score).Select(m => m.Note).ToListAsync());
        Assert.Equal(["Private", null], notes);
    }

    [Fact]
    public async Task Simultaneous_saves_for_the_same_new_day_end_up_as_one_entry()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2025, 6, 1);

        var responses = await Task.WhenAll(Enumerable.Range(1, 5).Select(score => Put(client, day, score)));

        Assert.All(responses, r => Assert.True(r.IsSuccessStatusCode, $"Got {(int)r.StatusCode}"));
        var count = await factory.WithDbAsync(db => db.MoodEntries.CountAsync(m => m.Date == day));
        Assert.Equal(1, count);
    }
}
