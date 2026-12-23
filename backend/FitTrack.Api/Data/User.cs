using System.Text.Json.Serialization;

namespace FitTrack.Api.Data;

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public required string DisplayName { get; set; }

    /// <summary>
    /// Only set for the development test user ("dev:test-user"), so the dev login can find it.
    /// Real accounts sign in with passkeys and leave this empty.
    /// </summary>
    public string? DevKey { get; set; }

    public List<Passkey> Passkeys { get; set; } = [];

    /// <summary>When the profile photo last changed (null: no photo). The photo itself is in <see cref="UserPhoto"/>.</summary>
    public DateTimeOffset? PhotoUpdatedAt { get; set; }

    /// <summary>
    /// When the welcome setup (photo, units, height…) was finished or skipped. Null: the app shows it
    /// after the next sign-in.
    /// </summary>
    public DateTimeOffset? SetupDoneAt { get; set; }

    /// <summary>When the feature tour was finished or skipped. Null: the app shows it (after the setup).</summary>
    public DateTimeOffset? TourDoneAt { get; set; }

    public decimal? HeightCm { get; set; }
    public DateOnly? BirthDate { get; set; }

    /// <summary>How numbers are shown. Everything is stored in kg, km and cm whatever is chosen.</summary>
    public WeightUnit WeightUnit { get; set; } = WeightUnit.Kg;
    public DistanceUnit DistanceUnit { get; set; } = DistanceUnit.Km;

    /// <summary>How the app looks (see Appearance).</summary>
    public ThemeChoice Theme { get; set; } = ThemeChoice.System;
    public AccentColor Accent { get; set; } = AccentColor.Default;
    public BackgroundStyle Background { get; set; } = BackgroundStyle.Decorated;
    public TextSize TextSize { get; set; } = TextSize.Medium;
    public CornerStyle Corners { get; set; } = CornerStyle.Rounded;
    public bool ReduceMotion { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset LastLoginAt { get; set; } = DateTimeOffset.UtcNow;
}

[JsonConverter(typeof(JsonStringEnumConverter<WeightUnit>))]
public enum WeightUnit { Kg, Lb }

/// <summary>Km also means body measurements in cm; Mi means inches.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<DistanceUnit>))]
public enum DistanceUnit { Km, Mi }

/// <summary>A small square profile picture (the browser shrinks it before uploading).</summary>
public class UserPhoto
{
    public Guid UserId { get; set; }
    public required byte[] Data { get; set; }
    public required string ContentType { get; set; }
}

public static class UserLimits
{
    public const int PhotoMaxBytes = 512 * 1024;
    public const decimal MinHeightCm = 50;
    public const decimal MaxHeightCm = 275;
    public const int DisplayNameMaxLength = 100;
    public const int PasskeyNameMaxLength = 100;
}
