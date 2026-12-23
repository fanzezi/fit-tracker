using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Routines;

/// <summary>
/// CRUD for the signed-in user's routines. Every query is filtered by the current user,
/// so someone else's routine is simply "not found".
/// </summary>
public static class RoutineEndpoints
{
    public static RouteGroupBuilder MapRoutineEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/routines").RequireAuthorization();

        group.MapGet("/", async (HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            return await db.Routines
                .Where(r => r.UserId == userId)
                .OrderByDescending(r => r.UpdatedAt)
                .Select(r => new RoutineSummary(r.Id, r.Name, r.Type, r.Items.Count, r.UpdatedAt))
                .ToListAsync();
        });

        group.MapGet("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var routine = await FindOwned(db, id, CurrentUserId(http));
            return routine is null ? Results.NotFound() : Results.Ok(RoutineDetail.From(routine));
        });

        group.MapPost("/", async (SaveRoutineRequest request, HttpContext http, AppDbContext db) =>
        {
            var errors = RoutineValidator.Validate(request);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            var routine = new Routine { Name = "", UserId = CurrentUserId(http) };
            Apply(routine, request);
            db.Routines.Add(routine);
            await db.SaveChangesAsync();

            return Results.Created($"/api/routines/{routine.Id}", RoutineDetail.From(routine));
        });

        group.MapPut("/{id:guid}", async (Guid id, SaveRoutineRequest request, HttpContext http, AppDbContext db) =>
        {
            var routine = await FindOwned(db, id, CurrentUserId(http));
            if (routine is null)
            {
                return Results.NotFound();
            }

            var errors = RoutineValidator.Validate(request);
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            Apply(routine, request);
            routine.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();

            return Results.Ok(RoutineDetail.From(routine));
        });

        group.MapDelete("/{id:guid}", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var deleted = await db.Routines
                .Where(r => r.Id == id && r.UserId == userId)
                .ExecuteDeleteAsync();
            return deleted == 0 ? Results.NotFound() : Results.NoContent();
        });

        return group;
    }

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");

    private static Task<Routine?> FindOwned(AppDbContext db, Guid id, Guid userId) =>
        db.Routines
            .Include(r => r.Items)
            .SingleOrDefaultAsync(r => r.Id == id && r.UserId == userId);

    /// <summary>Copies the request onto the entity. The exercise list is replaced as a whole.</summary>
    private static void Apply(Routine routine, SaveRoutineRequest request)
    {
        routine.Name = request.Name!.Trim();
        routine.Type = request.Type;
        routine.Notes = string.IsNullOrWhiteSpace(request.Notes) ? null : request.Notes.Trim();

        routine.Items.Clear();
        var position = 0;
        foreach (var item in request.Items ?? [])
        {
            routine.Items.Add(new RoutineItem
            {
                Name = item.Name!.Trim(),
                Position = position++,
                Target = (item.Target ?? new TargetDto()).ToEntity(),
            });
        }
    }
}
