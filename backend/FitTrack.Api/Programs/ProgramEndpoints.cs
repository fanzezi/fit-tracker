using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Programs;

/// <summary>
/// /api/programs: the library (built-in + your imports), importing a CSV, and following a
/// program "next in line": the next day is always the first one you haven't logged yet.
/// </summary>
public static class ProgramEndpoints
{
    public static void MapProgramEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/programs").RequireAuthorization();

        group.MapGet("/", async (HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var active = await ProgramStore.ActiveEnrollment(db, userId);
            var programs = await ProgramStore.Visible(db, userId)
                .OrderBy(p => p.OwnerId == null ? 0 : 1) // built-in first
                .ThenBy(p => p.Name)
                .Select(p => new ProgramSummary(
                    p.Id,
                    p.Name,
                    p.OwnerId == null,
                    p.Days.Count,
                    p.Days.SelectMany(d => d.Items).Count(),
                    active != null && active.ProgramId == p.Id))
                .ToListAsync();
            return Results.Ok(programs);
        });

        // The program you follow, with the next day in line. 204 when you follow none.
        group.MapGet("/active", async (HttpContext http, AppDbContext db) =>
        {
            var active = await ProgramStore.GetActive(db, CurrentUserId(http));
            return active is null ? Results.NoContent() : Results.Ok(active);
        });

        group.MapDelete("/active", async (HttpContext http, AppDbContext db) =>
        {
            // Logged workouts stay; they just stop counting towards a program.
            await db.ProgramEnrollments.Where(e => e.UserId == CurrentUserId(http)).ExecuteDeleteAsync();
            return Results.NoContent();
        });

        group.MapGet("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var program = await ProgramStore.FindVisibleWithDays(db, id, userId);
            if (program is null) return Results.NotFound();

            var active = await ProgramStore.ActiveEnrollment(db, userId);
            var done = active is not null && active.ProgramId == id
                ? await ProgramStore.CompletedDayIds(db, active.Id)
                : new HashSet<Guid>();
            var days = program.Days.OrderBy(d => d.Position).Select(d => ProgramDayDto.From(d, done.Contains(d.Id))).ToList();

            return Results.Ok(new ProgramDetail(
                program.Id,
                program.Name,
                program.OwnerId is null,
                program.OwnerId == userId,
                active?.ProgramId == id,
                days.Count(d => d.Done),
                days));
        });

        // One day plus its program, for the workout logger.
        group.MapGet("/days/{dayId:guid}", async (Guid dayId, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var day = await db.ProgramDays
                .AsNoTracking()
                .Include(d => d.Items)
                .SingleOrDefaultAsync(d => d.Id == dayId);
            if (day is null) return Results.NotFound();

            var program = await ProgramStore.Visible(db, userId)
                .Where(p => p.Id == day.ProgramId)
                .Select(p => new { p.Id, p.Name, Days = p.Days.Count })
                .SingleOrDefaultAsync();
            return program is null
                ? Results.NotFound()
                : Results.Ok(new ProgramDayContext(program.Id, program.Name, program.Days, ProgramDayDto.From(day)));
        });

        group.MapPost("/import", async (ImportProgramRequest request, HttpContext http, AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(request.Content))
                return Invalid("The file is empty.");
            if (request.Content.Length > ProgramLimits.MaxCsvLength)
                return Invalid($"The file is too large (at most {ProgramLimits.MaxCsvLength / 1024} KB).");

            var fallbackName = Path.GetFileNameWithoutExtension(request.FileName ?? "");
            var (parsed, errors) = ProgramCsv.Parse(request.Content, fallbackName);
            if (parsed is null)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["content"] = errors.Take(20).ToArray() });

            var program = ProgramStore.Build(parsed, CurrentUserId(http));
            db.Programs.Add(program);
            await db.SaveChangesAsync();
            return Results.Created($"/api/programs/{program.Id}",
                new ProgramSummary(program.Id, program.Name, false, program.Days.Count, program.Days.Sum(d => d.Items.Count), false));
        });

        group.MapDelete("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var program = await ProgramStore.Visible(db, userId).SingleOrDefaultAsync(p => p.Id == id);
            if (program is null) return Results.NotFound();
            if (program.OwnerId is null)
                return Results.Problem("Built-in programs can't be deleted.", statusCode: StatusCodes.Status403Forbidden);

            await db.Programs.Where(p => p.Id == id).ExecuteDeleteAsync();
            return Results.NoContent();
        });

        // Follow a program from day one. Replaces the program you followed before.
        group.MapPost("/{id:guid}/start", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            if (!await ProgramStore.Visible(db, userId).AnyAsync(p => p.Id == id)) return Results.NotFound();

            await using var tx = await db.Database.BeginTransactionAsync();
            await db.ProgramEnrollments.Where(e => e.UserId == userId).ExecuteDeleteAsync();
            db.ProgramEnrollments.Add(new ProgramEnrollment { UserId = userId, ProgramId = id });
            try
            {
                await db.SaveChangesAsync();
                await tx.CommitAsync();
            }
            catch (DbUpdateException)
            {
                // Two starts at the same moment: one wins, the other is told to retry.
                return Results.Conflict();
            }

            return Results.Ok(await ProgramStore.GetActive(db, userId));
        });
    }

    private static IResult Invalid(string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { ["content"] = [message] });

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
}
