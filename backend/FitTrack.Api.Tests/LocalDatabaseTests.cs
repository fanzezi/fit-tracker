using FitTrack.Api.Data;

namespace FitTrack.Api.Tests;

public sealed class LocalDatabaseTests : IDisposable
{
    private readonly DirectoryInfo _root = Directory.CreateTempSubdirectory("fittrack-env-");

    public void Dispose() => _root.Delete(recursive: true);

    [Fact]
    public void Reads_the_password_from_an_env_file_in_a_folder_above()
    {
        File.WriteAllText(Path.Combine(_root.FullName, ".env"), "# comment\r\nOTHER=1\r\nFITTRACK_DB_PASSWORD=a=b\r\n");
        var deep = _root.CreateSubdirectory("backend/bin");

        Assert.Equal("a=b", LocalDatabase.ReadFromEnvFile(deep.FullName));
    }

    [Fact]
    public void An_empty_password_counts_as_missing()
    {
        File.WriteAllText(Path.Combine(_root.FullName, ".env"), "FITTRACK_DB_PASSWORD=\n");

        Assert.Null(LocalDatabase.ReadFromEnvFile(_root.FullName));
    }

    [Fact]
    public void Keeps_a_password_that_is_already_in_the_connection_string()
    {
        Assert.Contains("Password=mine", LocalDatabase.WithPassword("Host=localhost;Username=x;Password=mine"));
    }
}
