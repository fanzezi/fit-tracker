using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using FitTrack.Api.Auth;
using Microsoft.AspNetCore.Mvc.Testing;

namespace FitTrack.Api.Tests;

[Collection("api")]
public class PasskeyEndpointsTests(ApiFactory factory)
{
    private HttpClient NewClient() =>
        factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<JsonElement> OptionsAsync(HttpClient client, string url, object? body = null)
    {
        var response = await client.PostAsJsonAsync(url, body ?? new { });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    /// <summary>Creates an account with a new passkey; the client ends up signed in.</summary>
    private static async Task<(HttpClient Client, SoftwareAuthenticator Device)> SignUpAsync(
        HttpClient client, string name = "Alex")
    {
        var device = new SoftwareAuthenticator();
        var options = await OptionsAsync(client, "/api/auth/passkeys/signup/options", new { displayName = name });
        var response = await client.PostAsJsonAsync("/api/auth/passkeys/signup",
            new { credential = device.Create(options), name = "Test phone" });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (client, device);
    }

    private static async Task<HttpResponseMessage> SignInAsync(HttpClient client, SoftwareAuthenticator device, ECDsa? signWith = null)
    {
        var options = await OptionsAsync(client, "/api/auth/passkeys/login/options");
        return await client.PostAsJsonAsync("/api/auth/passkeys/login", device.Get(options, signWith));
    }

    [Fact]
    public async Task Config_reports_passkeys_configured()
    {
        var config = await NewClient().GetFromJsonAsync<AuthConfigResponse>("/api/auth/config");
        Assert.True(config!.PasskeysConfigured);
    }

    [Fact]
    public async Task Sign_up_creates_the_account_and_signs_in()
    {
        var (client, _) = await SignUpAsync(NewClient(), "  Robin  ");

        var me = await client.GetFromJsonAsync<MeResponse>("/api/auth/me");
        Assert.Equal("Robin", me!.DisplayName);

        var passkeys = await client.GetFromJsonAsync<List<PasskeyDto>>("/api/account/passkeys");
        Assert.Equal("Test phone", Assert.Single(passkeys!).Name);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Sign_up_needs_a_name(string name)
    {
        var response = await NewClient().PostAsJsonAsync("/api/auth/passkeys/signup/options", new { displayName = name });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("displayName", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Sign_in_with_the_passkey_after_logging_out()
    {
        var (client, device) = await SignUpAsync(NewClient(), "Sam");
        await client.PostAsync("/api/auth/logout", null);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);

        // A fresh browser, so nothing is left over from the sign-up.
        var other = NewClient();
        var response = await SignInAsync(other, device);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var me = await other.GetFromJsonAsync<MeResponse>("/api/auth/me");
        Assert.Equal("Sam", me!.DisplayName);
        var passkey = Assert.Single((await other.GetFromJsonAsync<List<PasskeyDto>>("/api/account/passkeys"))!);
        Assert.NotNull(passkey.LastUsedAt);
    }

    [Fact]
    public async Task A_wrong_signature_does_not_sign_in()
    {
        var (_, device) = await SignUpAsync(NewClient());
        using var otherKey = ECDsa.Create(ECCurve.NamedCurves.nistP256);

        var client = NewClient();
        var response = await SignInAsync(client, device, signWith: otherKey);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task An_unknown_passkey_gets_401()
    {
        var client = NewClient();
        using var device = new SoftwareAuthenticator();

        var response = await SignInAsync(client, device);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task A_passkey_made_for_another_site_is_refused()
    {
        var client = NewClient();
        using var device = new SoftwareAuthenticator();
        var options = await OptionsAsync(client, "/api/auth/passkeys/signup/options", new { displayName = "Eve" });

        var response = await client.PostAsJsonAsync("/api/auth/passkeys/signup",
            new { credential = device.Create(options, origin: "https://evil.example") });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Each_request_can_be_answered_only_once()
    {
        var client = NewClient();
        using var device = new SoftwareAuthenticator();
        var options = await OptionsAsync(client, "/api/auth/passkeys/signup/options", new { displayName = "Kim" });
        var answer = new { credential = device.Create(options) };

        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/auth/passkeys/signup", answer)).StatusCode);
        var again = await client.PostAsJsonAsync("/api/auth/passkeys/signup", answer);

        Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);
        Assert.Contains("took too long", await again.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Sign_in_without_asking_for_options_first_is_refused()
    {
        var (_, device) = await SignUpAsync(NewClient());
        var client = NewClient();
        var options = await OptionsAsync(NewClient(), "/api/auth/passkeys/login/options"); // another browser's request

        var response = await client.PostAsJsonAsync("/api/auth/passkeys/login", device.Get(options));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Add_and_remove_passkeys_on_the_account()
    {
        var (client, _) = await SignUpAsync(NewClient(), "Jo");
        using var laptop = new SoftwareAuthenticator();

        var options = await OptionsAsync(client, "/api/account/passkeys/options");
        Assert.Equal(1, options.GetProperty("excludeCredentials").GetArrayLength());
        // Browsers only accept algorithm ids as numbers (-7 = ES256).
        var algorithms = options.GetProperty("pubKeyCredParams").EnumerateArray().Select(p => p.GetProperty("alg")).ToList();
        Assert.All(algorithms, alg => Assert.Equal(JsonValueKind.Number, alg.ValueKind));
        Assert.Contains(algorithms, alg => alg.GetInt32() == -7);
        var added = await client.PostAsJsonAsync("/api/account/passkeys",
            new { credential = laptop.Create(options), name = "Laptop" });
        Assert.Equal(HttpStatusCode.Created, added.StatusCode);

        // The new passkey signs in to the same account.
        var other = NewClient();
        Assert.Equal(HttpStatusCode.OK, (await SignInAsync(other, laptop)).StatusCode);
        Assert.Equal("Jo", (await other.GetFromJsonAsync<MeResponse>("/api/auth/me"))!.DisplayName);

        var passkeys = (await client.GetFromJsonAsync<List<PasskeyDto>>("/api/account/passkeys"))!;
        Assert.Equal(["Test phone", "Laptop"], passkeys.Select(p => p.Name));

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/account/passkeys/{passkeys[0].Id}")).StatusCode);
        var last = await client.DeleteAsync($"/api/account/passkeys/{passkeys[1].Id}");
        Assert.Equal(HttpStatusCode.Conflict, last.StatusCode);
        Assert.Contains("only passkey", await last.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Cannot_remove_someone_elses_passkey()
    {
        var (owner, _) = await SignUpAsync(NewClient(), "Owner");
        var id = (await owner.GetFromJsonAsync<List<PasskeyDto>>("/api/account/passkeys"))![0].Id;
        var (stranger, _) = await SignUpAsync(NewClient(), "Stranger");

        var response = await stranger.DeleteAsync($"/api/account/passkeys/{id}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Account_passkeys_need_a_signed_in_user()
    {
        var client = NewClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/account/passkeys")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsync("/api/account/passkeys/options", null)).StatusCode);
    }

    [Fact]
    public async Task The_test_user_can_add_a_passkey()
    {
        var client = await factory.CreateSignedInClientAsync();
        using var device = new SoftwareAuthenticator();

        var options = await OptionsAsync(client, "/api/account/passkeys/options");
        var added = await client.PostAsJsonAsync("/api/account/passkeys", new { credential = device.Create(options) });

        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        var dto = await added.Content.ReadFromJsonAsync<PasskeyDto>();
        Assert.Equal("Passkey", dto!.Name); // default name
    }
}
