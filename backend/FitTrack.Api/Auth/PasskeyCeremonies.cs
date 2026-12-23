using System.Security.Cryptography;
using Fido2NetLib;
using Microsoft.Extensions.Caching.Memory;

namespace FitTrack.Api.Auth;

public enum CeremonyKind { SignUp, SignIn, AddPasskey }

/// <summary>
/// What the server asked the browser for, kept until the browser answers.
/// Options holds the challenge the answer must sign.
/// </summary>
public sealed record Ceremony(CeremonyKind Kind, object Options, Guid UserId, string? DisplayName);

/// <summary>
/// Keeps each passkey request for five minutes, in memory, under a random id that only this
/// browser gets (in a cookie). A request can be answered once: Take removes it.
/// In memory is enough for one server; with several servers this would need a shared cache.
/// </summary>
public sealed class PasskeyCeremonies(IMemoryCache cache)
{
    private const string CookieName = "fittrack.webauthn";
    private static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(5);

    public void Begin(HttpContext http, Ceremony ceremony)
    {
        var id = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        cache.Set(Key(id), ceremony, Lifetime);
        http.Response.Cookies.Append(CookieName, id, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Strict,
            Secure = http.Request.IsHttps,
            Path = "/api",
            MaxAge = Lifetime,
        });
    }

    /// <summary>The waiting request of this kind, or null if there is none or it expired.</summary>
    public Ceremony? Take(HttpContext http, CeremonyKind kind)
    {
        if (!http.Request.Cookies.TryGetValue(CookieName, out var id) || string.IsNullOrEmpty(id))
        {
            return null;
        }

        http.Response.Cookies.Delete(CookieName, new CookieOptions { Path = "/api" });
        if (!cache.TryGetValue(Key(id), out Ceremony? ceremony))
        {
            return null;
        }

        cache.Remove(Key(id));
        return ceremony?.Kind == kind ? ceremony : null;
    }

    private static string Key(string id) => $"webauthn:{id}";
}
