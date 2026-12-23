using System.Text.Json.Serialization;
using FitTrack.Api.Achievements;
using FitTrack.Api.Auth;
using FitTrack.Api.Challenges;
using FitTrack.Api.Data;
using FitTrack.Api.Exercises;
using FitTrack.Api.Goals;
using FitTrack.Api.Measurements;
using FitTrack.Api.Mood;
using FitTrack.Api.Profile;
using FitTrack.Api.Records;
using FitTrack.Api.Programs;
using FitTrack.Api.Routines;
using FitTrack.Api.Workouts;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AppDbContext>(options =>
{
    var connectionString = builder.Configuration.GetConnectionString("Default");
    options.UseNpgsql(builder.Environment.IsDevelopment() ? LocalDatabase.WithPassword(connectionString) : connectionString);
});

builder.Services.AddAppAuth(builder.Configuration);
builder.Services.AddProblemDetails();

// Malformed request bodies (e.g. an unknown routine type) should answer 400, not throw.
// By default Development throws here, which the exception handler would turn into a 500.
builder.Services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = false);

// Send enums as "Gym"/"Yoga" in JSON instead of 0/1, and refuse plain numbers.
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter(allowIntegerValues: false)));

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    if (app.Environment.IsDevelopment())
    {
        // Keep the local database schema up to date automatically.
        db.Database.Migrate();
    }

    // Built-in programs (Programs/BuiltIn/*.csv), added once. A database problem here must not
    // stop the app from starting: the programs are simply added on a later start.
    try
    {
        await ProgramSeeder.SeedAsync(db, app.Logger);
    }
    catch (Exception ex)
    {
        app.Logger.LogError(ex, "Could not add the built-in programs.");
    }
}

app.UseExceptionHandler();
app.UseStatusCodePages(); // gives empty 4xx responses a ProblemDetails JSON body
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/api/health", () => Results.Ok(new { status = "ok" }));
app.MapAuthEndpoints(app.Environment, app.Configuration);
app.MapPasskeyEndpoints();
app.MapRoutineEndpoints();
app.MapMoodEndpoints();
app.MapWorkoutEndpoints();
app.MapFocusEndpoints();
app.MapProgramEndpoints();
app.MapGoalEndpoints();
app.MapRecordEndpoints();
app.MapExerciseEndpoints();
app.MapProfileEndpoints();
app.MapMeasurementEndpoints();
app.MapAchievementEndpoints();
app.MapChallengeEndpoints();
app.MapWorkoutImpactEndpoints();

app.Run();

// Makes Program visible to the integration tests (WebApplicationFactory<Program>).
public partial class Program;
