using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using FitTrack.Api.Measurements;
using FitTrack.Api.Profile;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Tests;

[Collection("api")]
public class ProfileEndpointsTests(ApiFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.UtcNow);

    // The smallest real files of each kind are not needed: the server only checks the first bytes.
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4];

    private static HttpContent Image(byte[] data, string type)
    {
        var content = new ByteArrayContent(data);
        content.Headers.ContentType = new MediaTypeHeaderValue(type);
        return content;
    }

    [Theory]
    [InlineData("/api/profile/stats")]
    [InlineData("/api/profile/photo")]
    [InlineData("/api/profile/export")]
    [InlineData("/api/measurements")]
    public async Task Profile_needs_a_signed_in_user(string url) =>
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync(url)).StatusCode);

    [Fact]
    public async Task Save_details_and_units_then_put_them_back()
    {
        var client = await factory.CreateSignedInClientAsync();
        var before = (await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!;

        try
        {
            var put = await client.PutAsJsonAsync("/api/profile",
                new SaveProfileRequest("  Sam  ", 181.25m, new DateOnly(1990, 5, 1), WeightUnit.Lb, DistanceUnit.Mi), Json);
            Assert.Equal(HttpStatusCode.OK, put.StatusCode);

            var me = (await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!;
            Assert.Equal(("Sam", 181.3m, new DateOnly(1990, 5, 1), WeightUnit.Lb, DistanceUnit.Mi),
                (me.DisplayName, me.HeightCm, me.BirthDate, me.WeightUnit, me.DistanceUnit));
        }
        finally
        {
            await client.PutAsJsonAsync("/api/profile",
                new SaveProfileRequest(before.DisplayName, before.HeightCm, before.BirthDate, before.WeightUnit, before.DistanceUnit), Json);
        }
    }

    [Fact]
    public async Task A_new_account_sees_the_setup_until_it_is_done()
    {
        var client = await StrangerClient($"Setup {Guid.NewGuid():N}");
        Assert.False((await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!.SetupDone);

        var done = await client.PostAsync("/api/profile/setup-done", null);
        Assert.True((await done.Content.ReadFromJsonAsync<MeResponse>(Json))!.SetupDone);

        // Again: still done, and the first date is kept.
        var first = await factory.WithDbAsync(db => db.Users.Where(u => u.SetupDoneAt != null).MaxAsync(u => u.SetupDoneAt));
        await client.PostAsync("/api/profile/setup-done", null);
        Assert.True((await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!.SetupDone);
        Assert.Equal(first, await factory.WithDbAsync(db => db.Users.Where(u => u.SetupDoneAt != null).MaxAsync(u => u.SetupDoneAt)));
    }

    [Fact]
    public async Task The_look_of_the_app_is_saved_on_the_account()
    {
        var client = await StrangerClient($"Looks {Guid.NewGuid():N}");
        var me = (await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!;
        Assert.Equal(new Appearance(), me.Appearance); // System theme, default accent, decorated, medium, rounded, motion on

        var look = new Appearance(ThemeChoice.Dark, AccentColor.Ocean, BackgroundStyle.Ripples, TextSize.Large, CornerStyle.Square, ReduceMotion: true);
        var saved = await client.PutAsJsonAsync("/api/profile/appearance", look, Json);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal(look, (await saved.Content.ReadFromJsonAsync<MeResponse>(Json))!.Appearance);
        Assert.Equal(look, (await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!.Appearance);

        // Unknown options are refused, and nothing changes.
        var bad = await client.PutAsJsonAsync("/api/profile/appearance", new { theme = "Dark", accent = "Neon" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        var numeric = await client.PutAsJsonAsync("/api/profile/appearance", new { theme = 2, accent = 99 });
        Assert.Equal(HttpStatusCode.BadRequest, numeric.StatusCode);
        Assert.Equal(look, (await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!.Appearance);
    }

    [Fact]
    public async Task A_new_account_sees_the_tour_until_it_is_done()
    {
        var client = await StrangerClient($"Tour {Guid.NewGuid():N}");
        Assert.False((await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!.TourDone);

        var done = await client.PostAsync("/api/profile/tour-done", null);
        Assert.True((await done.Content.ReadFromJsonAsync<MeResponse>(Json))!.TourDone);
        Assert.True((await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!.TourDone);
    }

    [Fact]
    public async Task Bad_details_are_refused()
    {
        var client = await factory.CreateSignedInClientAsync();
        var response = await client.PutAsJsonAsync("/api/profile",
            new SaveProfileRequest(" ", 20, Today.AddDays(5), WeightUnit.Kg, DistanceUnit.Km), Json);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.Contains("displayName", body);
        Assert.Contains("heightCm", body);
        Assert.Contains("birthDate", body);
    }

    [Fact]
    public async Task Photo_upload_read_and_remove()
    {
        var client = await factory.CreateSignedInClientAsync();

        var put = await client.PutAsync("/api/profile/photo", Image(Jpeg, "image/jpeg"));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var me = (await put.Content.ReadFromJsonAsync<MeResponse>(Json))!;
        Assert.StartsWith("/api/profile/photo?v=", me.PhotoUrl);

        var get = await client.GetAsync(me.PhotoUrl);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        Assert.Equal("image/jpeg", get.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Jpeg, await get.Content.ReadAsByteArrayAsync());

        // Someone else has no photo, and can't see this one.
        var stranger = await StrangerClient();
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync("/api/profile/photo")).StatusCode);

        var delete = await client.DeleteAsync("/api/profile/photo");
        Assert.Null((await delete.Content.ReadFromJsonAsync<MeResponse>(Json))!.PhotoUrl);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/profile/photo")).StatusCode);
    }

    [Theory]
    [InlineData("image/gif", new byte[] { 0x47, 0x49, 0x46, 0x38 })]
    [InlineData("image/png", new byte[] { 0xFF, 0xD8, 0xFF, 0xE0 })] // says PNG, is a JPEG
    [InlineData("text/html", new byte[] { 0x3C, 0x68 })]
    public async Task Only_real_pictures_are_accepted(string type, byte[] data)
    {
        var client = await factory.CreateSignedInClientAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsync("/api/profile/photo", Image(data, type))).StatusCode);
    }

    [Fact]
    public async Task Too_big_a_photo_is_refused()
    {
        var client = await factory.CreateSignedInClientAsync();
        var big = new byte[UserLimits.PhotoMaxBytes + 1];
        Jpeg.CopyTo(big, 0);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsync("/api/profile/photo", Image(big, "image/jpeg"))).StatusCode);
    }

    [Fact]
    public async Task Measurements_log_replace_and_delete()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2001, 1, 1); // far from anything else the tests log

        var first = await client.PostAsJsonAsync("/api/measurements", new SaveMeasurementsRequest(day,
            new() { [MeasurementKind.Weight] = 72.456m, [MeasurementKind.Waist] = 81 }), Json);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);

        // Same day again: replaces the weight, keeps the waist.
        await client.PostAsJsonAsync("/api/measurements",
            new SaveMeasurementsRequest(day, new() { [MeasurementKind.Weight] = 71 }), Json);

        var all = (await client.GetFromJsonAsync<List<MeasurementResponse>>("/api/measurements", Json))!
            .Where(m => m.Date == day).ToList();
        Assert.Equivalent(new[] { (MeasurementKind.Weight, 71m), (MeasurementKind.Waist, 81m) },
            all.Select(m => (m.Kind, m.Value)).ToList());

        // Not visible to, or deletable by, anyone else.
        var stranger = await StrangerClient();
        Assert.DoesNotContain((await stranger.GetFromJsonAsync<List<MeasurementResponse>>("/api/measurements", Json))!,
            m => m.Date == day);
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.DeleteAsync($"/api/measurements/{all[0].Id}")).StatusCode);

        foreach (var m in all)
        {
            Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/measurements/{m.Id}")).StatusCode);
        }
    }

    [Fact]
    public async Task Bad_measurements_are_refused()
    {
        var client = await factory.CreateSignedInClientAsync();

        var outOfRange = await client.PostAsJsonAsync("/api/measurements",
            new SaveMeasurementsRequest(Today, new() { [MeasurementKind.Weight] = 5, [MeasurementKind.BodyFat] = 90 }), Json);
        Assert.Equal(HttpStatusCode.BadRequest, outOfRange.StatusCode);
        var body = await outOfRange.Content.ReadAsStringAsync();
        Assert.Contains("values.Weight", body);
        Assert.Contains("values.BodyFat", body);

        var empty = await client.PostAsJsonAsync("/api/measurements", new SaveMeasurementsRequest(Today, new()), Json);
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);

        var future = await client.PostAsJsonAsync("/api/measurements",
            new SaveMeasurementsRequest(Today.AddDays(3), new() { [MeasurementKind.Weight] = 70 }), Json);
        Assert.Equal(HttpStatusCode.BadRequest, future.StatusCode);
    }

    [Fact]
    public async Task Stats_count_finished_workouts_only()
    {
        var name = $"Stats {Guid.NewGuid():N}";
        var client = await StrangerClient(name);
        await factory.WithDbAsync(async db =>
        {
            var user = await db.Users.Where(u => u.DisplayName == name).SingleAsync();
            foreach (var inProgress in new[] { false, true })
            {
                db.WorkoutSessions.Add(new WorkoutSession
                {
                    UserId = user.Id,
                    Name = "Profile stats run",
                    Type = RoutineType.Running,
                    Date = Today,
                    InProgress = inProgress,
                    Entries = [new SessionEntry { Name = "Run", Actual = new ItemTarget { DistanceKm = 12, DurationMinutes = 60 } }],
                });
            }
            return await db.SaveChangesAsync();
        });

        var stats = (await client.GetFromJsonAsync<LifetimeStatsResponse>(
            $"/api/profile/stats?today={Today:yyyy-MM-dd}", Json))!;
        Assert.Equal(1, stats.TotalWorkouts);
        Assert.Equal(12, stats.TotalDistanceKm);
        Assert.Equal(1, stats.CurrentStreakDays);
    }

    [Fact]
    public async Task Export_downloads_everything_as_one_file()
    {
        var client = await factory.CreateSignedInClientAsync();
        var day = new DateOnly(2001, 2, 2);
        await client.PostAsJsonAsync("/api/measurements",
            new SaveMeasurementsRequest(day, new() { [MeasurementKind.Chest] = 100 }), Json);

        try
        {
            var response = await client.GetAsync("/api/profile/export");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("application/json", response.Content.Headers.ContentType!.MediaType);
            Assert.StartsWith("fittrack-export-", response.Content.Headers.ContentDisposition!.FileName!.Trim('"'));

            var export = (await response.Content.ReadFromJsonAsync<DataExport>(Json))!;
            Assert.NotEmpty(export.Profile.DisplayName);
            Assert.Null(export.Profile.PhotoUrl);
            Assert.Contains(export.Measurements, m => m.Date == day && m.Kind == MeasurementKind.Chest && m.Value == 100);
            Assert.NotNull(export.Workouts);
            Assert.NotNull(export.Routines);
            Assert.NotNull(export.Mood);
            Assert.NotNull(export.Goals);
        }
        finally
        {
            await factory.WithDbAsync(db => db.BodyMeasurements.Where(m => m.Date == day).ExecuteDeleteAsync());
        }
    }

    /// <summary>A brand-new account (signed up with a software passkey), signed in.</summary>
    private async Task<HttpClient> StrangerClient(string name = "Profile stranger")
    {
        var client = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions { HandleCookies = true });
        var device = new SoftwareAuthenticator();
        var options = await (await client.PostAsJsonAsync("/api/auth/passkeys/signup/options", new { displayName = name }))
            .Content.ReadFromJsonAsync<JsonElement>();
        var response = await client.PostAsJsonAsync("/api/auth/passkeys/signup",
            new { credential = device.Create(options), name = "Test phone" });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return client;
    }
}
