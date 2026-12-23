using System.Text.Json.Serialization;

namespace FitTrack.Api.Data;

/// <summary>Light or dark; System follows the device's own setting.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<ThemeChoice>))]
public enum ThemeChoice { System, Light, Dark }

/// <summary>The accent colour. Default is the theme's own: rose when dark, green when light.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<AccentColor>))]
public enum AccentColor { Default, Rose, Green, Ocean, Violet, Sunset, Berry }

/// <summary>Decorated: the glow (dark) and leaves (light). Plain: just the colour. The rest are patterns in the accent colour.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<BackgroundStyle>))]
public enum BackgroundStyle { Decorated, Plain, Aurora, Dots, Grid, Ripples }

[JsonConverter(typeof(JsonStringEnumConverter<TextSize>))]
public enum TextSize { Small, Medium, Large }

[JsonConverter(typeof(JsonStringEnumConverter<CornerStyle>))]
public enum CornerStyle { Rounded, Soft, Square }

/// <summary>How the app looks for one user, on every device they use.</summary>
public record Appearance(
    ThemeChoice Theme = ThemeChoice.System,
    AccentColor Accent = AccentColor.Default,
    BackgroundStyle Background = BackgroundStyle.Decorated,
    TextSize TextSize = TextSize.Medium,
    CornerStyle Corners = CornerStyle.Rounded,
    bool ReduceMotion = false);
