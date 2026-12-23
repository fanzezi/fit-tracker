using System.Net;
using System.Net.Http.Json;
using FitTrack.Api.Auth;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace FitTrack.Api.Tests;

public class DevLoginTests
{
    [Theory]
    [InlineData("Development", "true", true)]
    [InlineData("Development", "false", false)]
    [InlineData("Development", null, false)]
    [InlineData("Production", "true", false)] // the flag alone must never be enough
    [InlineData("Staging", "true", false)]
    public void IsEnabled_requires_development_and_flag(string environment, string? flag, bool expected)
    {
        var settings = new Dictionary<string, string?>();
        if (flag is not null)
        {
            settings["Authentication:DevLogin:Enabled"] = flag;
        }

        var config = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();

        Assert.Equal(expected, DevLogin.IsEnabled(new FakeEnvironment(environment), config));
    }

    [Fact]
    public async Task Production_has_no_dev_login_endpoint_even_with_flag_set()
    {
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Production");
            builder.UseSetting("Authentication:DevLogin:Enabled", "true");
            builder.UseSetting("ConnectionStrings:Default", "Host=unused;Database=unused");
        });
        var client = factory.CreateClient();

        var login = await client.PostAsync("/api/auth/dev-login", null);
        Assert.Equal(HttpStatusCode.NotFound, login.StatusCode);

        var config = await client.GetFromJsonAsync<AuthConfigResponse>("/api/auth/config");
        Assert.False(config!.DevLoginEnabled);
        Assert.False(config.PasskeysConfigured);

        // No passkey settings for production in appsettings.json: the endpoints say so instead of failing.
        var passkey = await client.PostAsync("/api/auth/passkeys/login/options", null);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, passkey.StatusCode);
    }

    private sealed class FakeEnvironment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "FitTrack.Api";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
