using FitTrack.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Programs;

/// <summary>Database work for programs: building them from a parsed CSV, visibility, and progress.</summary>
public static class ProgramStore
{
    public static TrainingProgram Build(ParsedProgram parsed, Guid? ownerId, string? builtInKey = null) => new()
    {
        Name = parsed.Name,
        OwnerId = ownerId,
        BuiltInKey = builtInKey,
        Days = parsed.Days.Select((d, dayIndex) => new ProgramDay
        {
            Position = dayIndex,
            DayNumber = d.DayNumber,
            Name = d.Name,
            Items = d.Items.Select((i, itemIndex) => new ProgramItem
            {
                Position = itemIndex,
                Name = i.Name,
                Sets = i.Sets,
                Reps = i.Reps,
                DurationMinutes = i.DurationMinutes,
                Dropset = i.Dropset,
                SupersetGroup = i.SupersetGroup,
            }).ToList(),
        }).ToList(),
    };

    /// <summary>Built-in programs, plus the user's own imports.</summary>
    public static IQueryable<TrainingProgram> Visible(AppDbContext db, Guid userId) =>
        db.Programs.Where(p => p.OwnerId == null || p.OwnerId == userId);

    public static Task<TrainingProgram?> FindVisibleWithDays(AppDbContext db, Guid id, Guid userId) =>
        Visible(db, userId)
            .AsNoTracking()
            .Include(p => p.Days).ThenInclude(d => d.Items)
            .AsSplitQuery()
            .SingleOrDefaultAsync(p => p.Id == id);

    public static Task<ProgramEnrollment?> ActiveEnrollment(AppDbContext db, Guid userId) =>
        db.ProgramEnrollments.AsNoTracking().SingleOrDefaultAsync(e => e.UserId == userId);

    /// <summary>Ids of the program days already logged during this enrollment.</summary>
    public static async Task<HashSet<Guid>> CompletedDayIds(AppDbContext db, Guid enrollmentId) =>
        (await db.WorkoutSessions
            .Where(s => s.EnrollmentId == enrollmentId && s.ProgramDayId != null && !s.InProgress)
            .Select(s => s.ProgramDayId!.Value)
            .Distinct()
            .ToListAsync())
        .ToHashSet();

    /// <summary>Progress and the next day in line: the first day (in order) not yet logged.</summary>
    public static async Task<ActiveProgram?> GetActive(AppDbContext db, Guid userId)
    {
        var enrollment = await ActiveEnrollment(db, userId);
        if (enrollment is null) return null;

        var program = await db.Programs
            .AsNoTracking()
            .Include(p => p.Days).ThenInclude(d => d.Items)
            .AsSplitQuery()
            .SingleAsync(p => p.Id == enrollment.ProgramId);
        var done = await CompletedDayIds(db, enrollment.Id);

        var days = program.Days.OrderBy(d => d.Position).ToList();
        var next = days.FirstOrDefault(d => !done.Contains(d.Id));
        return new ActiveProgram(
            program.Id,
            program.Name,
            enrollment.StartedAt,
            days.Count(d => done.Contains(d.Id)),
            days.Count,
            next is null ? null : ProgramDayDto.From(next));
    }
}
