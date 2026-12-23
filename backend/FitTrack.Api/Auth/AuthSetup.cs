using System.Security.Claims;
using Fido2NetLib;
using FitTrack.Api.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace FitTrack.Api.Auth;

public static class AuthSetup
{
    /// <summary>Claim holding our own user id.</summary>
    public const string UserIdClaim = "uid";

    public static IServiceCollection AddAppAuth(this IServiceCollection services, IConfiguration config)
    {
        services
            .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(options =>
            {
                options.Cookie.Name = "fittrack.auth";
                options.Cookie.HttpOnly = true;
                options.Cookie.SameSite = SameSiteMode.Lax;
                // "SameAsRequest" lets it work on http://localhost in development.
                // In production the site runs on https, so the cookie is Secure there.
                options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
                options.ExpireTimeSpan = TimeSpan.FromDays(14);
                options.SlidingExpiration = true;

                // This is an API: answer 401/403 instead of redirecting to a login page.
                options.Events.OnRedirectToLogin = ctx =>
                {
                    ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    return Task.CompletedTask;
                };
                options.Events.OnRedirectToAccessDenied = ctx =>
                {
                    ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
                    return Task.CompletedTask;
                };
            });

        var passkeys = PasskeySettings.From(config);
        services.AddSingleton(passkeys);
        // Always registered so the endpoints can be built; while passkeys are not configured
        // they answer 503 before this is used (see PasskeyEndpoints.RequireConfigured).
        services.AddSingleton<IFido2>(new Fido2(new Fido2Configuration
        {
            RPID = passkeys.RpId ?? "not-configured",
            RPName = passkeys.RpName,
            Origins = passkeys.Origins.ToHashSet(),
        }));

        services.AddMemoryCache();
        services.AddSingleton<PasskeyCeremonies>();
        services.AddAuthorization();
        return services;
    }

    /// <summary>Sets the session cookie for this user.</summary>
    public static Task SignInAsync(this HttpContext http, User user)
    {
        var identity = new ClaimsIdentity(
            [
                new Claim(UserIdClaim, user.Id.ToString()),
                new Claim(ClaimTypes.Name, user.DisplayName),
            ],
            CookieAuthenticationDefaults.AuthenticationScheme);

        return http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    }

    public static Guid? GetUserId(this ClaimsPrincipal principal) =>
        Guid.TryParse(principal.FindFirstValue(UserIdClaim), out var id) ? id : null;
}

/// <summary>
/// Where passkeys may be used, from "Authentication:Passkeys" in configuration.
/// RpId is the site's domain without scheme or port ("localhost", "fittrack.example.com");
/// Origins are the full addresses the browser shows ("http://localhost:4200").
/// A passkey only works on the domain it was created for.
/// </summary>
public sealed record PasskeySettings(string? RpId, string RpName, string[] Origins)
{
    public bool IsConfigured => !string.IsNullOrWhiteSpace(RpId) && Origins.Length > 0;

    public static PasskeySettings From(IConfiguration config)
    {
        var section = config.GetSection("Authentication:Passkeys");
        return new PasskeySettings(
            section["RpId"],
            section["RpName"] ?? "FitTrack",
            section.GetSection("Origins").Get<string[]>() ?? []);
    }
}
