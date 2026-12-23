using FitTrack.Api.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace FitTrack.Api.Auth;

/// <summary>The signed-in person: who they are, their profile details and how they want numbers shown.</summary>
public record MeResponse(
    Guid Id,
    string DisplayName,
    string? PhotoUrl,
    decimal? HeightCm,
    DateOnly? BirthDate,
    WeightUnit WeightUnit,
    DistanceUnit DistanceUnit,
    DateTimeOffset MemberSince,
    // False until the welcome setup is finished or skipped.
    bool SetupDone,
    // False until the feature tour is finished or skipped.
    bool TourDone,
    Appearance Appearance);
public record AuthConfigResponse(bool PasskeysConfigured, bool DevLoginEnabled);

public static class AuthEndpoints
{
    public static RouteGroupBuilder MapAuthEndpoints(
        this IEndpointRouteBuilder app, IHostEnvironment env, IConfiguration config)
    {
        var group = app.MapGroup("/api/auth");

        // Tells the frontend which sign-in options to show.
        group.MapGet("/config", (PasskeySettings passkeys) =>
            new AuthConfigResponse(passkeys.IsConfigured, DevLogin.IsEnabled(env, config)));

        group.MapDevLogin(env, config);

        group.MapGet("/me", async (HttpContext http, AppDbContext db) =>
        {
            var userId = http.User.GetUserId();
            var user = userId is null ? null : await db.Users.FindAsync(userId.Value);
            if (user is null)
            {
                // Cookie points at a user that no longer exists, e.g. after a database reset.
                await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                return Results.Unauthorized();
            }

            return Results.Ok(ToMe(user));
        }).RequireAuthorization();

        group.MapPost("/logout", async (HttpContext http) =>
        {
            await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        });

        return group;
    }

    public static MeResponse ToMe(User user) => new(
        user.Id,
        user.DisplayName,
        // The version in the address makes browsers fetch a changed photo instead of a cached one.
        user.PhotoUpdatedAt is { } changed ? $"/api/profile/photo?v={changed.ToUnixTimeMilliseconds()}" : null,
        user.HeightCm,
        user.BirthDate,
        user.WeightUnit,
        user.DistanceUnit,
        user.CreatedAt,
        user.SetupDoneAt is not null,
        user.TourDoneAt is not null,
        new Appearance(user.Theme, user.Accent, user.Background, user.TextSize, user.Corners, user.ReduceMotion));
}
