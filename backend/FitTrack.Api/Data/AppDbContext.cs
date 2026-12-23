using Microsoft.EntityFrameworkCore;

namespace FitTrack.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Passkey> Passkeys => Set<Passkey>();
    public DbSet<UserPhoto> UserPhotos => Set<UserPhoto>();
    public DbSet<BodyMeasurement> BodyMeasurements => Set<BodyMeasurement>();
    public DbSet<AchievementSeen> AchievementsSeen => Set<AchievementSeen>();
    public DbSet<Routine> Routines => Set<Routine>();
    public DbSet<Goal> Goals => Set<Goal>();
    public DbSet<MonthlyChallenge> MonthlyChallenges => Set<MonthlyChallenge>();
    public DbSet<MoodEntry> MoodEntries => Set<MoodEntry>();
    public DbSet<WorkoutSession> WorkoutSessions => Set<WorkoutSession>();
    public DbSet<TrainingProgram> Programs => Set<TrainingProgram>();
    public DbSet<ProgramDay> ProgramDays => Set<ProgramDay>();
    public DbSet<ProgramEnrollment> ProgramEnrollments => Set<ProgramEnrollment>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(user =>
        {
            user.ToTable("users");
            user.HasIndex(u => u.DevKey).IsUnique();
            user.Property(u => u.DevKey).HasMaxLength(100);
            user.Property(u => u.DisplayName).HasMaxLength(UserLimits.DisplayNameMaxLength);
            user.Property(u => u.HeightCm).HasPrecision(5, 1);
            user.Property(u => u.WeightUnit).HasConversion<string>().HasMaxLength(10);
            user.Property(u => u.DistanceUnit).HasConversion<string>().HasMaxLength(10);
            user.Property(u => u.Theme).HasConversion<string>().HasMaxLength(10);
            user.Property(u => u.Accent).HasConversion<string>().HasMaxLength(10);
            user.Property(u => u.Background).HasConversion<string>().HasMaxLength(10);
            user.Property(u => u.TextSize).HasConversion<string>().HasMaxLength(10);
            user.Property(u => u.Corners).HasConversion<string>().HasMaxLength(10);
        });

        modelBuilder.Entity<UserPhoto>(photo =>
        {
            photo.ToTable("user_photos");
            photo.HasKey(p => p.UserId);
            photo.Property(p => p.ContentType).HasMaxLength(50);
            photo.HasOne<User>()
                .WithOne()
                .HasForeignKey<UserPhoto>(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AchievementSeen>(seen =>
        {
            seen.ToTable("achievements_seen");
            seen.HasKey(a => new { a.UserId, a.Key });
            seen.Property(a => a.Key).HasMaxLength(50);
            seen.HasOne<User>().WithMany().HasForeignKey(a => a.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<BodyMeasurement>(m =>
        {
            m.ToTable("body_measurements", table => table.HasCheckConstraint("CK_body_measurements_value", "\"Value\" > 0"));
            m.Property(x => x.Id).ValueGeneratedNever();
            m.Property(x => x.Kind).HasConversion<string>().HasMaxLength(20);
            m.Property(x => x.Value).HasPrecision(7, 2);
            // One value per kind per day: logging again that day replaces it.
            m.HasIndex(x => new { x.UserId, x.Kind, x.Date }).IsUnique();
            m.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Passkey>(passkey =>
        {
            passkey.ToTable("passkeys");
            passkey.Property(p => p.Id).ValueGeneratedNever();
            passkey.HasIndex(p => p.CredentialId).IsUnique();
            passkey.Property(p => p.CredentialId).HasMaxLength(1023);
            passkey.Property(p => p.Name).HasMaxLength(UserLimits.PasskeyNameMaxLength);
            passkey.HasOne<User>()
                .WithMany(u => u.Passkeys)
                .HasForeignKey(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Routine>(routine =>
        {
            routine.ToTable("routines");
            // Ids are created in C# (Guid.CreateVersion7). Telling EF "never generated" means a new
            // object with an id already set is treated as new (INSERT), not as existing (UPDATE).
            routine.Property(r => r.Id).ValueGeneratedNever();
            routine.Property(r => r.Name).HasMaxLength(RoutineLimits.NameMaxLength);
            routine.Property(r => r.Notes).HasMaxLength(RoutineLimits.NotesMaxLength);
            // Store "Gym", "Yoga"... instead of 0, 1... so the database is readable.
            routine.Property(r => r.Type).HasConversion<string>().HasMaxLength(20);
            routine.HasIndex(r => new { r.UserId, r.UpdatedAt });

            routine.HasOne(r => r.User)
                .WithMany()
                .HasForeignKey(r => r.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            routine.HasMany(r => r.Items)
                .WithOne()
                .HasForeignKey(i => i.RoutineId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<RoutineItem>(item =>
        {
            item.ToTable("routine_items");
            item.Property(i => i.Id).ValueGeneratedNever(); // see the comment on Routine.Id
            item.Property(i => i.Name).HasMaxLength(RoutineLimits.NameMaxLength);
            item.HasIndex(i => new { i.RoutineId, i.Position });
            item.ComplexProperty(i => i.Target, target => target.ToJson("target"));
        });

        modelBuilder.Entity<MoodEntry>(mood =>
        {
            mood.ToTable("mood_entries", table =>
                table.HasCheckConstraint("CK_mood_entries_score", $"\"Score\" BETWEEN {MoodLimits.MinScore} AND {MoodLimits.MaxScore}"));
            mood.Property(m => m.Id).ValueGeneratedNever();
            mood.Property(m => m.Note).HasMaxLength(MoodLimits.NoteMaxLength);
            // One entry per user per day; also the index used for date-range queries.
            mood.HasIndex(m => new { m.UserId, m.Date }).IsUnique();

            mood.HasOne(m => m.User)
                .WithMany()
                .HasForeignKey(m => m.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MonthlyChallenge>(challenge =>
        {
            challenge.ToTable("monthly_challenges", table => table.HasCheckConstraint("CK_monthly_challenges_target", "\"Target\" > 0"));
            challenge.Property(c => c.Id).ValueGeneratedNever();
            challenge.Property(c => c.Metric).HasConversion<string>().HasMaxLength(20);
            challenge.Property(c => c.Target).HasPrecision(12, 2);
            // One challenge per month.
            challenge.HasIndex(c => new { c.UserId, c.Month }).IsUnique();
            challenge.HasOne(c => c.User).WithMany().HasForeignKey(c => c.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Goal>(goal =>
        {
            goal.ToTable("goals", table => table.HasCheckConstraint("CK_goals_target", "\"Target\" > 0"));
            goal.Property(g => g.Id).ValueGeneratedNever();
            goal.Property(g => g.Metric).HasConversion<string>().HasMaxLength(20);
            goal.Property(g => g.Type).HasConversion<string>().HasMaxLength(20);
            goal.Property(g => g.Target).HasPrecision(8, 2);

            goal.HasOne(g => g.User)
                .WithMany()
                .HasForeignKey(g => g.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<WorkoutSession>(session =>
        {
            session.ToTable("workout_sessions");
            session.Property(s => s.Id).ValueGeneratedNever();
            session.Property(s => s.Name).HasMaxLength(RoutineLimits.NameMaxLength);
            session.Property(s => s.Notes).HasMaxLength(RoutineLimits.NotesMaxLength);
            session.Property(s => s.Type).HasConversion<string>().HasMaxLength(20);
            session.HasIndex(s => new { s.UserId, s.Date });
            // At most one unfinished (focus mode) workout per user.
            session.HasIndex(s => s.UserId)
                .IsUnique()
                .HasFilter("\"InProgress\"")
                .HasDatabaseName("IX_workout_sessions_UserId_in_progress");

            session.HasOne(s => s.User)
                .WithMany()
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            // Deleting a routine keeps the history; the link just goes away.
            session.HasOne(s => s.Routine)
                .WithMany()
                .HasForeignKey(s => s.RoutineId)
                .OnDelete(DeleteBehavior.SetNull);

            session.HasMany(s => s.Entries)
                .WithOne()
                .HasForeignKey(e => e.SessionId)
                .OnDelete(DeleteBehavior.Cascade);

            // Deleting a program or stopping it keeps the workouts; only the links go away.
            session.HasOne(s => s.ProgramDay)
                .WithMany()
                .HasForeignKey(s => s.ProgramDayId)
                .OnDelete(DeleteBehavior.SetNull);

            session.HasOne(s => s.Enrollment)
                .WithMany()
                .HasForeignKey(s => s.EnrollmentId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<TrainingProgram>(program =>
        {
            program.ToTable("programs");
            program.Property(p => p.Id).ValueGeneratedNever();
            program.Property(p => p.Name).HasMaxLength(ProgramLimits.NameMaxLength);
            program.Property(p => p.BuiltInKey).HasMaxLength(50);
            program.HasIndex(p => p.BuiltInKey).IsUnique();
            program.HasIndex(p => p.OwnerId);

            program.HasOne(p => p.Owner)
                .WithMany()
                .HasForeignKey(p => p.OwnerId)
                .OnDelete(DeleteBehavior.Cascade);

            program.HasMany(p => p.Days)
                .WithOne()
                .HasForeignKey(d => d.ProgramId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProgramDay>(day =>
        {
            day.ToTable("program_days");
            day.Property(d => d.Id).ValueGeneratedNever();
            day.Property(d => d.Name).HasMaxLength(ProgramLimits.NameMaxLength);
            day.HasIndex(d => new { d.ProgramId, d.Position });

            day.HasMany(d => d.Items)
                .WithOne()
                .HasForeignKey(i => i.DayId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProgramItem>(item =>
        {
            item.ToTable("program_items");
            item.Property(i => i.Id).ValueGeneratedNever();
            item.Property(i => i.Name).HasMaxLength(ProgramLimits.NameMaxLength);
            item.Property(i => i.DurationMinutes).HasPrecision(6, 1);
            item.HasIndex(i => new { i.DayId, i.Position });
        });

        modelBuilder.Entity<ProgramEnrollment>(enrollment =>
        {
            enrollment.ToTable("program_enrollments");
            enrollment.Property(e => e.Id).ValueGeneratedNever();
            // One program at a time per user.
            enrollment.HasIndex(e => e.UserId).IsUnique();

            enrollment.HasOne(e => e.User)
                .WithMany()
                .HasForeignKey(e => e.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            enrollment.HasOne(e => e.Program)
                .WithMany()
                .HasForeignKey(e => e.ProgramId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<SessionEntry>(entry =>
        {
            entry.ToTable("session_entries");
            entry.Property(e => e.Id).ValueGeneratedNever();
            entry.Property(e => e.Name).HasMaxLength(RoutineLimits.NameMaxLength);
            entry.HasIndex(e => new { e.SessionId, e.Position });
            entry.ComplexProperty(e => e.Actual, actual => actual.ToJson("actual"));
            entry.ComplexProperty(e => e.Plan, plan => plan.ToJson("plan"));
            entry.ComplexCollection(e => e.Sets, sets => sets.ToJson("sets"));
        });
    }
}

public static class RoutineLimits
{
    public const int NameMaxLength = 100;
    public const int NotesMaxLength = 2000;
    public const int MaxItems = 50;
}
