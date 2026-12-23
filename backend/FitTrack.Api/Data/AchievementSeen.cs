namespace FitTrack.Api.Data;

/// <summary>
/// An achievement the user has been shown ("Achievements/Achievements.cs" works out which are reached).
/// Only this is stored, so the app celebrates each one once.
/// </summary>
public class AchievementSeen
{
    public Guid UserId { get; set; }
    public required string Key { get; set; }
    public DateTimeOffset SeenAt { get; set; } = DateTimeOffset.UtcNow;
}
