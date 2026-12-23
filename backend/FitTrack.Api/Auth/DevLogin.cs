using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Auth;

/// <summary>
/// Development-only shortcut: sign in as a fixed test user without a passkey.
/// Only active when BOTH the environment is Development AND
/// Authentication:DevLogin:Enabled is true (set in appsettings.Development.json).
/// In any other environment the endpoint is never even registered.
/// </summary>
public static class DevLogin
{
    public const string TestUserKey = "dev:test-user";

    public static bool IsEnabled(IHostEnvironment env, IConfiguration config) =>
        env.IsDevelopment() && config.GetValue("Authentication:DevLogin:Enabled", false);

    public static void MapDevLogin(this RouteGroupBuilder group, IHostEnvironment env, IConfiguration config)
    {
        if (!IsEnabled(env, config))
        {
            return;
        }

        group.MapPost("/dev-login", async (HttpContext http, AppDbContext db) =>
        {
            var user = await db.Users.SingleOrDefaultAsync(u => u.DevKey == TestUserKey);
            if (user is null)
            {
                user = new User { DevKey = TestUserKey, DisplayName = "Test User" };
                db.Users.Add(user);
            }

            user.LastLoginAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();

            await http.SignInAsync(user);
            return Results.NoContent();
        });
    }
}
