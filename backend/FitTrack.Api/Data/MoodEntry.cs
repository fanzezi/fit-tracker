namespace FitTrack.Api.Data;

/// <summary>How a user felt on one calendar day. At most one entry per user per day.</summary>
public class MoodEntry
{
    public Guid Id { get; set; } = Guid.CreateVersion7();

    public Guid UserId { get; set; }
    public User? User { get; set; }

    /// <summary>The user's local calendar day (sent by the browser, so time zones don't shift it).</summary>
    public DateOnly Date { get; set; }

    /// <summary>1 = awful … 5 = great.</summary>
    public int Score { get; set; }

    public string? Note { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public static class MoodLimits
{
    public const int MinScore = 1;
    public const int MaxScore = 5;
    public const int NoteMaxLength = 500;
    public const int MaxRangeDays = 366;
    public static readonly DateOnly EarliestDate = new(2000, 1, 1);
}
