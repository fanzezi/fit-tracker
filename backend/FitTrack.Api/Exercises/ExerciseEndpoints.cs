using FitTrack.Api.Auth;
using FitTrack.Api.Records;

namespace FitTrack.Api.Exercises;

/// <summary>
/// The exercises you have logged (/api/exercises) and the history of one
/// (/api/exercises/history?name=Bench%20press). A query parameter, as names can hold any character.
/// </summary>
public static class ExerciseEndpoints
{
    public static void MapExerciseEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/exercises").RequireAuthorization();

        group.MapGet("/", async (HttpContext http, Data.AppDbContext db) =>
            ExerciseHistory.List(await RecordEndpoints.FinishedSessions(db, UserId(http))));

        group.MapGet("/history", async (string? name, HttpContext http, Data.AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(name))
            {
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["name"] = ["Say which exercise."] });
            }

            var history = ExerciseHistory.For(name, await RecordEndpoints.FinishedSessions(db, UserId(http)));
            return history is null ? Results.NotFound() : Results.Ok(history);
        });
    }

    private static Guid UserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
}
