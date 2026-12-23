using System.Net.Http.Json;
using FitTrack.Api.Data;
using FitTrack.Api.Programs;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FitTrack.Api.Tests;

/// <summary>
/// Runs the real API (Development mode) against a separate "fittrack_test" database
/// in the local Docker container. Requires `docker compose up -d`.
/// Every test class in the "api" collection shares one instance; data is wiped once at start.
/// </summary>
public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    /// <summary>The local Docker database (its password comes from .env), unless FITTRACK_TEST_DB is set (GitHub does, see .github/workflows/tests.yml).</summary>
    public static readonly string TestConnectionString =
        Environment.GetEnvironmentVariable("FITTRACK_TEST_DB")
        ?? "Host=localhost;Port=5433;Database=fittrack_test;Username=fittrack";

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.ConfigureAppConfiguration((_, config) =>
            config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Default"] = TestConnectionString,
                ["Authentication:DevLogin:Enabled"] = "true",
                ["Authentication:Passkeys:RpId"] = SoftwareAuthenticator.RpId,
                ["Authentication:Passkeys:Origins:0"] = SoftwareAuthenticator.Origin,
            }));
    }

    public async Task InitializeAsync()
    {
        // Starting the server runs the migrations (Program.cs, Development only).
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        // CASCADE empties every table that points at users, programs included, so put the
        // built-in programs back afterwards.
        await db.Database.ExecuteSqlRawAsync("TRUNCATE TABLE users CASCADE");
        await ProgramSeeder.SeedAsync(db);
    }

    public new Task DisposeAsync() => base.DisposeAsync().AsTask();

    /// <summary>A client signed in as the shared dev test user.</summary>
    public async Task<HttpClient> CreateSignedInClientAsync()
    {
        var client = CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var response = await client.PostAsync("/api/auth/dev-login", null);
        response.EnsureSuccessStatusCode();
        return client;
    }

    /// <summary>A client signed in as a brand-new account (signed up with a passkey), so its data starts empty.</summary>
    public async Task<HttpClient> CreateNewUserClientAsync(string name)
    {
        var client = CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var device = new SoftwareAuthenticator();
        var options = await (await client.PostAsJsonAsync("/api/auth/passkeys/signup/options", new { displayName = name }))
            .Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        var response = await client.PostAsJsonAsync("/api/auth/passkeys/signup", new { credential = device.Create(options), name = "Test phone" });
        response.EnsureSuccessStatusCode();
        return client;
    }

    public async Task<T> WithDbAsync<T>(Func<AppDbContext, Task<T>> action)
    {
        using var scope = Services.CreateScope();
        return await action(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }
}

[CollectionDefinition("api")]
public class ApiCollection : ICollectionFixture<ApiFactory>;
