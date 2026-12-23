using Npgsql;

namespace FitTrack.Api.Data;

/// <summary>
/// Local development only: adds the database password from the .env file in the project root (never committed),
/// the same file docker-compose.yml reads. Deployed sites set the whole ConnectionStrings:Default instead.
/// </summary>
public static class LocalDatabase
{
    public const string PasswordKey = "FITTRACK_DB_PASSWORD";

    /// <summary>The connection string with the local password added, unless it already has one.</summary>
    public static string WithPassword(string? connectionString)
    {
        var builder = new NpgsqlConnectionStringBuilder(connectionString);
        if (string.IsNullOrEmpty(builder.Password))
        {
            builder.Password = Environment.GetEnvironmentVariable(PasswordKey) is { Length: > 0 } fromEnvironment
                ? fromEnvironment
                : ReadFromEnvFile(AppContext.BaseDirectory)
                  ?? throw new InvalidOperationException(
                      $"No local database password. Copy .env.example to .env in the project root and set {PasswordKey}.");
        }

        return builder.ConnectionString;
    }

    /// <summary>The password from the nearest .env file in this folder or one above it, or null.</summary>
    public static string? ReadFromEnvFile(string startFolder)
    {
        for (var folder = new DirectoryInfo(startFolder); folder is not null; folder = folder.Parent)
        {
            var file = Path.Combine(folder.FullName, ".env");
            if (!File.Exists(file))
            {
                continue;
            }

            var prefix = PasswordKey + "=";
            var value = File.ReadLines(file)
                .Select(line => line.Trim())
                .FirstOrDefault(line => line.StartsWith(prefix, StringComparison.Ordinal))?[prefix.Length..]
                .Trim();
            return string.IsNullOrEmpty(value) ? null : value;
        }

        return null;
    }
}
