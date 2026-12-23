using FitTrack.Api.Auth;
using FitTrack.Api.Data;
using FitTrack.Api.Records;
using FitTrack.Api.Routines;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Workouts;

/// <summary>
/// Focus mode: a workout done one exercise at a time, logged set by set.
/// It is a normal workout with <see cref="WorkoutSession.InProgress"/> set until you finish it,
/// so it can be resumed on any device. Finished ones can be opened in focus mode again to edit.
/// </summary>
public static class FocusEndpoints
{
    public const int MaxSetsPerExercise = 30;

    public static void MapFocusEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/workouts").RequireAuthorization();

        // The unfinished workout, if any (204 when none).
        group.MapGet("/live", async (HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var s = await db.WorkoutSessions.AsNoTracking()
                .Include(x => x.Entries)
                .SingleOrDefaultAsync(x => x.UserId == userId && x.InProgress);
            return s is null
                ? Results.NoContent()
                : Results.Ok(new OngoingWorkout(s.Id, s.Name, s.CreatedAt, s.Entries.Count,
                    s.Entries.Count(e => e.Sets.Count > 0), s.CurrentEntry));
        });

        group.MapPost("/live", async (StartFocusRequest request, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);

            var ongoing = await db.WorkoutSessions.AsNoTracking()
                .Where(s => s.UserId == userId && s.InProgress)
                .Select(s => new { s.Id, s.Name })
                .SingleOrDefaultAsync();
            if (ongoing is not null) return AlreadyOngoing(ongoing.Id, ongoing.Name);

            var today = request.Today ?? DateOnly.FromDateTime(DateTime.UtcNow);
            if (today > WorkoutEndpoints.LatestAllowedDate())
                return Invalid("today", "That day is in the future.");

            var session = new WorkoutSession { Name = "", UserId = userId, Type = RoutineType.Gym, Date = today, InProgress = true };

            if (request.ProgramDayId is { } dayId)
            {
                var enrollment = await db.ProgramEnrollments.AsNoTracking().SingleOrDefaultAsync(e => e.UserId == userId);
                var day = enrollment is null ? null : await db.ProgramDays.AsNoTracking()
                    .Include(d => d.Items)
                    .SingleOrDefaultAsync(d => d.Id == dayId && d.ProgramId == enrollment.ProgramId);
                if (day is null) return Invalid("programDayId", "That day isn't part of the program you're following.");

                var programName = await db.Programs.Where(p => p.Id == day.ProgramId).Select(p => p.Name).SingleAsync();
                session.Name = Truncate($"{programName} · {DayTitle(day)}");
                session.ProgramDayId = day.Id;
                session.EnrollmentId = enrollment!.Id;
                session.Entries = day.Items.OrderBy(i => i.Position).Select((i, index) => new SessionEntry
                {
                    Name = i.Name,
                    Position = index,
                    Plan = new ItemTarget { Sets = i.Sets, Reps = i.Reps, DurationMinutes = i.DurationMinutes },
                    Dropset = i.Dropset,
                    SupersetGroup = i.SupersetGroup,
                }).ToList();
            }
            else if (request.RoutineId is { } routineId)
            {
                var routine = await db.Routines.AsNoTracking()
                    .Include(r => r.Items)
                    .SingleOrDefaultAsync(r => r.Id == routineId && r.UserId == userId);
                if (routine is null) return Invalid("routineId", "Routine not found.");
                if (routine.Type != RoutineType.Gym) return Invalid("routineId", "Focus mode is for gym routines.");
                if (routine.Items.Count == 0) return Invalid("routineId", "This routine has no exercises yet.");

                session.Name = routine.Name;
                session.RoutineId = routine.Id;
                session.Entries = routine.Items.OrderBy(i => i.Position).Select((i, index) => new SessionEntry
                {
                    Name = i.Name,
                    Position = index,
                    Plan = new ItemTarget { Sets = i.Target.Sets, Reps = i.Target.Reps, WeightKg = i.Target.WeightKg, DurationMinutes = i.Target.DurationMinutes },
                }).ToList();
            }
            else
            {
                return Invalid("programDayId", "Pick a program day or a routine to start.");
            }

            db.WorkoutSessions.Add(session);
            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                // Started twice at the same moment (two tabs): the unique index lets one win.
                return Results.Problem("You already have a workout in progress.", statusCode: StatusCodes.Status409Conflict);
            }

            return Results.Created($"/api/workouts/{session.Id}/focus", await ToFocus(db, session, userId));
        });

        group.MapGet("/{id:guid}/focus", async (Guid id, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var session = await WorkoutEndpoints.FindOwned(db, id, userId);
            return session is null ? Results.NotFound() : Results.Ok(await ToFocus(db, session, userId));
        });

        // Saves the sets (after every "Log set") and which exercise is in focus.
        group.MapPut("/{id:guid}/focus", async (Guid id, SaveFocusRequest request, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var session = await WorkoutEndpoints.FindOwned(db, id, userId);
            if (session is null) return Results.NotFound();

            var errors = new ErrorBag();
            RoutineValidator.ValidateNotes(request.Notes, errors);
            var updates = request.Entries ?? [];
            for (var i = 0; i < updates.Count; i++)
            {
                if (session.Entries.All(e => e.Id != updates[i].Id))
                    errors.Add($"entries[{i}].id", "Unknown exercise.");
                ValidateSets(updates[i].Sets ?? [], $"entries[{i}]", errors);
            }
            var problems = errors.ToDictionary();
            if (problems.Count > 0) return Results.ValidationProblem(problems);

            foreach (var update in updates)
            {
                var entry = session.Entries.Single(e => e.Id == update.Id);
                entry.Sets = (update.Sets ?? []).Select(s => s.ToEntity()).ToList();
                entry.Actual = WorkoutMath.Summarize(entry.Sets);
            }
            session.CurrentEntry = Math.Clamp(request.CurrentEntry, 0, Math.Max(0, session.Entries.Count - 1));
            session.Notes = string.IsNullOrWhiteSpace(request.Notes) ? null : request.Notes.Trim();
            session.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();

            return Results.Ok(await ToFocus(db, session, userId));
        });

        // Ends the workout: exercises without any logged set are dropped (you skipped them).
        group.MapPost("/{id:guid}/finish", async (Guid id, FinishFocusRequest request, HttpContext http, AppDbContext db) =>
        {
            var userId = CurrentUserId(http);
            var session = await WorkoutEndpoints.FindOwned(db, id, userId);
            if (session is null) return Results.NotFound();
            if (!session.InProgress)
                return Results.Problem("This workout is already finished.", statusCode: StatusCodes.Status409Conflict);

            var date = request.Date ?? session.Date;
            if (date > WorkoutEndpoints.LatestAllowedDate()) return Invalid("date", "You can't log a workout for a future day.");
            if (session.Entries.All(e => e.Sets.Count == 0))
                return Invalid("sets", "Log at least one set before finishing (or discard the workout).");

            session.Entries.RemoveAll(e => e.Sets.Count == 0);
            var position = 0;
            foreach (var entry in session.Entries.OrderBy(e => e.Position)) entry.Position = position++;
            session.InProgress = false;
            session.CurrentEntry = 0;
            session.Date = date;
            session.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();

            return Results.Ok(WorkoutDetail.From(session, await RecordEndpoints.SetInAsync(db, session)));
        });
    }

    private static void ValidateSets(List<SetDto> sets, string key, ErrorBag errors)
    {
        if (sets.Count > MaxSetsPerExercise)
            errors.Add($"{key}.sets", $"At most {MaxSetsPerExercise} sets per exercise.");
        for (var j = 0; j < sets.Count; j++)
        {
            var s = sets[j];
            var setKey = $"{key}.sets[{j}]";
            if (s.Reps is null && s.DurationMinutes is null)
                errors.Add(setKey, "A set needs reps or a duration.");
            if (s.Reps is < 1 or > 500)
                errors.Add($"{setKey}.reps", "Must be between 1 and 500.");
            if (s.WeightKg is < 0 or > 1000)
                errors.Add($"{setKey}.weightKg", "Must be between 0 and 1000.");
            if (s.DurationMinutes is <= 0 or > 1440)
                errors.Add($"{setKey}.durationMinutes", "Must be more than 0 and at most 1440.");
        }
    }

    /// <summary>The workout plus, per exercise, your last and best set from earlier finished workouts.</summary>
    private static async Task<FocusWorkout> ToFocus(AppDbContext db, WorkoutSession session, Guid userId)
    {
        var names = session.Entries.Select(e => e.Name.Trim().ToLower()).Distinct().ToList();
        var earlier = await db.WorkoutSessions.AsNoTracking()
            .Include(s => s.Entries)
            .Where(s => s.UserId == userId && !s.InProgress && s.Id != session.Id)
            .Where(s => s.Entries.Any(e => names.Contains(e.Name.Trim().ToLower())))
            .ToListAsync();

        var history = earlier
            .SelectMany(s => s.Entries.Select(e => (s.Date, s.CreatedAt, Entry: e)))
            .GroupBy(x => x.Entry.Name.Trim(), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.OrdinalIgnoreCase);

        var entries = session.Entries.OrderBy(e => e.Position).Select(e =>
        {
            SetHistory? last = null, best = null;
            if (history.TryGetValue(e.Name.Trim(), out var past))
            {
                var latest = past.OrderByDescending(x => x.Date).ThenByDescending(x => x.CreatedAt).First();
                if (WorkoutMath.BestSet(WorkoutMath.SetsOf(latest.Entry)) is { } lastSet)
                    last = new SetHistory(latest.Date, SetDto.From(lastSet));

                var bestOverall = past
                    .SelectMany(x => WorkoutMath.SetsOf(x.Entry).Select(set => (x.Date, Set: set)))
                    .ToList();
                if (WorkoutMath.BestSet(bestOverall.Select(x => x.Set)) is { } bestSet)
                    best = new SetHistory(bestOverall.First(x => x.Set == bestSet).Date, SetDto.From(bestSet));
            }

            return new FocusEntry(e.Id, e.Name, TargetDto.From(e.Plan), e.Dropset, e.SupersetGroup,
                e.Sets.Select(SetDto.From).ToList(), last, best);
        }).ToList();

        return new FocusWorkout(session.Id, session.Name, session.Date, session.InProgress, session.CurrentEntry,
            session.Notes, session.ProgramDayId, session.CreatedAt, entries);
    }

    /// <summary>"Day 12 · Legs" (just "Day 48" when the plan gave the day no name).</summary>
    private static string DayTitle(ProgramDay day) =>
        string.Equals(day.Name, $"Day {day.DayNumber}", StringComparison.OrdinalIgnoreCase)
            ? day.Name
            : $"Day {day.DayNumber} · {day.Name}";

    private static string Truncate(string name) =>
        name.Length <= RoutineLimits.NameMaxLength ? name : name[..RoutineLimits.NameMaxLength];

    private static IResult AlreadyOngoing(Guid id, string name) => Results.Problem(
        $"You already have a workout in progress: {name}.",
        statusCode: StatusCodes.Status409Conflict,
        extensions: new Dictionary<string, object?> { ["workoutId"] = id });

    private static IResult Invalid(string key, string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [key] = [message] });

    private static Guid CurrentUserId(HttpContext http) =>
        http.User.GetUserId() ?? throw new InvalidOperationException("Endpoint requires a signed-in user.");
}
