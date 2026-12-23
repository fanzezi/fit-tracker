using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Programs;

/// <summary>
/// Adds the built-in programs (Programs/BuiltIn/*.csv, copied next to the app) once.
/// The file name is the program's key, so renaming a file adds it again.
/// </summary>
public static class ProgramSeeder
{
    public static string BuiltInFolder => Path.Combine(AppContext.BaseDirectory, "Programs", "BuiltIn");

    public static async Task SeedAsync(AppDbContext db, ILogger? logger = null)
    {
        if (!Directory.Exists(BuiltInFolder)) return;

        foreach (var file in Directory.GetFiles(BuiltInFolder, "*.csv").Order())
        {
            var key = Path.GetFileNameWithoutExtension(file).ToLowerInvariant();
            if (await db.Programs.AnyAsync(p => p.BuiltInKey == key)) continue;

            var (parsed, errors) = ProgramCsv.Parse(await File.ReadAllTextAsync(file), key);
            if (parsed is null)
            {
                // A broken built-in file is a bug in the repo: say so loudly, but keep the app running.
                logger?.LogError("Built-in program {File} could not be read: {Errors}", file, string.Join(" | ", errors));
                continue;
            }

            db.Programs.Add(ProgramStore.Build(parsed, ownerId: null, builtInKey: key));
            await db.SaveChangesAsync();
            logger?.LogInformation("Added built-in program {Name}", parsed.Name);
        }
    }
}
