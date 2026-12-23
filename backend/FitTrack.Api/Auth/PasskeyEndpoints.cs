using Fido2NetLib;
using Fido2NetLib.Objects;
using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Auth;

public record SignUpOptionsRequest(string? DisplayName);
public record PasskeyRegistration(AuthenticatorAttestationRawResponse? Credential, string? Name);
public record PasskeyDto(Guid Id, string Name, bool IsBackedUp, DateTimeOffset CreatedAt, DateTimeOffset? LastUsedAt);

/// <summary>
/// Passkey (WebAuthn) sign-up, sign-in and management. Each one is two calls:
/// ".../options" returns what the browser passes to navigator.credentials.create() or get(),
/// then the second call sends back the browser's answer, which the server verifies.
/// </summary>
public static class PasskeyEndpoints
{
    public static void MapPasskeyEndpoints(this IEndpointRouteBuilder app)
    {
        var auth = app.MapGroup("/api/auth/passkeys").AddEndpointFilter(RequireConfigured);

        auth.MapPost("/signup/options", (SignUpOptionsRequest request, HttpContext http, IFido2 fido2, PasskeyCeremonies ceremonies) =>
        {
            var name = request.DisplayName?.Trim() ?? "";
            if (name.Length is 0 or > UserLimits.DisplayNameMaxLength)
            {
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["displayName"] = [$"Enter a name of 1–{UserLimits.DisplayNameMaxLength} characters."],
                });
            }

            // The account is only created once the passkey is verified, with this id.
            var userId = Guid.CreateVersion7();
            var options = NewCredentialOptions(fido2, userId, name, []);
            ceremonies.Begin(http, new Ceremony(CeremonyKind.SignUp, options, userId, name));
            return FidoJson(options);
        });

        auth.MapPost("/signup", async (PasskeyRegistration request, HttpContext http, IFido2 fido2,
            PasskeyCeremonies ceremonies, AppDbContext db, CancellationToken ct) =>
        {
            var ceremony = ceremonies.Take(http, CeremonyKind.SignUp);
            if (ceremony is null)
            {
                return Expired();
            }

            var credential = await VerifyNewCredentialAsync(request, ceremony, fido2, db, ct);
            if (credential is null)
            {
                return NotVerified();
            }

            var user = new User { Id = ceremony.UserId, DisplayName = ceremony.DisplayName! };
            user.Passkeys.Add(ToPasskey(credential, request.Name, user.Id));
            db.Users.Add(user);
            await db.SaveChangesAsync(ct);

            await http.SignInAsync(user);
            return Results.Ok(AuthEndpoints.ToMe(user));
        });

        auth.MapPost("/login/options", (HttpContext http, IFido2 fido2, PasskeyCeremonies ceremonies) =>
        {
            // No allow-list: the browser offers every passkey it has for this site.
            var options = fido2.GetAssertionOptions(new GetAssertionOptionsParams
            {
                AllowedCredentials = [],
                UserVerification = UserVerificationRequirement.Preferred,
            });
            ceremonies.Begin(http, new Ceremony(CeremonyKind.SignIn, options, Guid.Empty, null));
            return FidoJson(options);
        });

        auth.MapPost("/login", async (AuthenticatorAssertionRawResponse? credential, HttpContext http, IFido2 fido2,
            PasskeyCeremonies ceremonies, AppDbContext db, CancellationToken ct) =>
        {
            var ceremony = ceremonies.Take(http, CeremonyKind.SignIn);
            if (ceremony is null)
            {
                return Expired();
            }

            if (credential?.RawId is not { Length: > 0 } rawId)
            {
                return NotVerified();
            }

            var passkey = await db.Passkeys.SingleOrDefaultAsync(p => p.CredentialId == rawId, ct);
            if (passkey is null)
            {
                return Results.Problem(
                    "This passkey isn't linked to a FitTrack account. It may have been removed.",
                    statusCode: StatusCodes.Status401Unauthorized);
            }

            try
            {
                var result = await fido2.MakeAssertionAsync(new MakeAssertionParams
                {
                    AssertionResponse = credential,
                    OriginalOptions = (AssertionOptions)ceremony.Options,
                    StoredPublicKey = passkey.PublicKey,
                    StoredSignatureCounter = passkey.SignCount,
                    // The browser says which account the passkey belongs to; it must match ours.
                    IsUserHandleOwnerOfCredentialIdCallback = (args, _) =>
                        Task.FromResult(args.UserHandle.AsSpan().SequenceEqual(passkey.UserId.ToByteArray())),
                }, ct);

                passkey.SignCount = result.SignCount;
                passkey.IsBackedUp = result.IsBackedUp;
            }
            catch (Fido2VerificationException)
            {
                return NotVerified();
            }

            var now = DateTimeOffset.UtcNow;
            passkey.LastUsedAt = now;
            var user = await db.Users.SingleAsync(u => u.Id == passkey.UserId, ct);
            user.LastLoginAt = now;
            await db.SaveChangesAsync(ct);

            await http.SignInAsync(user);
            return Results.Ok(AuthEndpoints.ToMe(user));
        });

        var account = app.MapGroup("/api/account/passkeys").RequireAuthorization().AddEndpointFilter(RequireConfigured);

        account.MapGet("/", async (HttpContext http, AppDbContext db, CancellationToken ct) =>
        {
            var userId = http.User.GetUserId()!.Value;
            return await db.Passkeys
                .Where(p => p.UserId == userId)
                .OrderBy(p => p.CreatedAt)
                .Select(p => new PasskeyDto(p.Id, p.Name, p.IsBackedUp, p.CreatedAt, p.LastUsedAt))
                .ToListAsync(ct);
        });

        account.MapPost("/options", async (HttpContext http, IFido2 fido2, PasskeyCeremonies ceremonies,
            AppDbContext db, CancellationToken ct) =>
        {
            var userId = http.User.GetUserId()!.Value;
            var user = await db.Users.Include(u => u.Passkeys).SingleOrDefaultAsync(u => u.Id == userId, ct);
            if (user is null)
            {
                return Results.Unauthorized();
            }

            // Tells the browser which passkeys the account already has, so the same device isn't added twice.
            var existing = user.Passkeys.Select(p => new PublicKeyCredentialDescriptor(p.CredentialId)).ToList();
            var options = NewCredentialOptions(fido2, user.Id, user.DisplayName, existing);
            ceremonies.Begin(http, new Ceremony(CeremonyKind.AddPasskey, options, user.Id, user.DisplayName));
            return FidoJson(options);
        });

        account.MapPost("/", async (PasskeyRegistration request, HttpContext http, IFido2 fido2,
            PasskeyCeremonies ceremonies, AppDbContext db, CancellationToken ct) =>
        {
            var userId = http.User.GetUserId()!.Value;
            var ceremony = ceremonies.Take(http, CeremonyKind.AddPasskey);
            if (ceremony is null || ceremony.UserId != userId)
            {
                return Expired();
            }

            var credential = await VerifyNewCredentialAsync(request, ceremony, fido2, db, ct);
            if (credential is null)
            {
                return NotVerified();
            }

            var passkey = ToPasskey(credential, request.Name, userId);
            db.Passkeys.Add(passkey);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/account/passkeys/{passkey.Id}",
                new PasskeyDto(passkey.Id, passkey.Name, passkey.IsBackedUp, passkey.CreatedAt, passkey.LastUsedAt));
        });

        account.MapDelete("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db, CancellationToken ct) =>
        {
            var userId = http.User.GetUserId()!.Value;
            var passkeys = await db.Passkeys.Where(p => p.UserId == userId).ToListAsync(ct);
            var passkey = passkeys.SingleOrDefault(p => p.Id == id);
            if (passkey is null)
            {
                return Results.NotFound();
            }

            if (passkeys.Count == 1)
            {
                return Results.Problem(
                    "This is your only passkey. Add another one first, or you couldn't sign in again.",
                    statusCode: StatusCodes.Status409Conflict);
            }

            db.Passkeys.Remove(passkey);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static CredentialCreateOptions NewCredentialOptions(
        IFido2 fido2, Guid userId, string displayName, IReadOnlyList<PublicKeyCredentialDescriptor> exclude) =>
        fido2.RequestNewCredential(new RequestNewCredentialParams
        {
            // The user handle is our user id: random, and says nothing about the person.
            User = new Fido2User { Id = userId.ToByteArray(), Name = displayName, DisplayName = displayName },
            ExcludeCredentials = exclude,
            AuthenticatorSelection = new AuthenticatorSelection
            {
                // A discoverable credential (a real passkey): sign-in needs no user name.
                ResidentKey = ResidentKeyRequirement.Required,
                UserVerification = UserVerificationRequirement.Preferred,
            },
            AttestationPreference = AttestationConveyancePreference.None,
        });

    /// <summary>Checks the browser's answer against the request. Null if it doesn't verify.</summary>
    private static async Task<RegisteredPublicKeyCredential?> VerifyNewCredentialAsync(
        PasskeyRegistration request, Ceremony ceremony, IFido2 fido2, AppDbContext db, CancellationToken ct)
    {
        if (request.Credential is null)
        {
            return null;
        }

        try
        {
            return await fido2.MakeNewCredentialAsync(new MakeNewCredentialParams
            {
                AttestationResponse = request.Credential,
                OriginalOptions = (CredentialCreateOptions)ceremony.Options,
                IsCredentialIdUniqueToUserCallback = async (args, token) =>
                    !await db.Passkeys.AnyAsync(p => p.CredentialId == args.CredentialId, token),
            }, ct);
        }
        catch (Fido2VerificationException)
        {
            return null;
        }
    }

    private static Passkey ToPasskey(RegisteredPublicKeyCredential credential, string? name, Guid userId)
    {
        var trimmed = name?.Trim() ?? "";
        return new Passkey
        {
            UserId = userId,
            CredentialId = credential.Id,
            PublicKey = credential.PublicKey,
            SignCount = credential.SignCount,
            Transports = credential.Transports?.Select(t => t.ToString().ToLowerInvariant()).ToArray() ?? [],
            IsBackedUp = credential.IsBackedUp,
            Name = trimmed.Length == 0 ? "Passkey" : trimmed[..Math.Min(trimmed.Length, UserLimits.PasskeyNameMaxLength)],
        };
    }

    /// <summary>
    /// Sends the library's options with its own JSON settings. The app-wide enum-as-string setting
    /// would turn algorithm ids into names ("ES256"), but browsers need the numbers (-7).
    /// </summary>
    private static IResult FidoJson(object options) =>
        Results.Text(System.Text.Json.JsonSerializer.Serialize(options, options.GetType(), FidoJsonOptions), "application/json");

    private static readonly System.Text.Json.JsonSerializerOptions FidoJsonOptions = new()
    {
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };

    private static IResult Expired() => Results.Problem(
        "That took too long or was already used. Please try again.",
        statusCode: StatusCodes.Status400BadRequest);

    private static IResult NotVerified() => Results.Problem(
        "The passkey could not be verified. Please try again.",
        statusCode: StatusCodes.Status400BadRequest);

    private static async ValueTask<object?> RequireConfigured(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var settings = ctx.HttpContext.RequestServices.GetRequiredService<PasskeySettings>();
        if (!settings.IsConfigured)
        {
            return Results.Problem(
                "Passkeys are not configured. Set Authentication:Passkeys:RpId and Origins (see README.md).",
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }

        return await next(ctx);
    }
}
