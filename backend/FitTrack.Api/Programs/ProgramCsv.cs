using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using FitTrack.Api.Data;

namespace FitTrack.Api.Programs;

public record ParsedItem(string Name, int? Sets, int? Reps, decimal? DurationMinutes, bool Dropset, int? SupersetGroup);

public record ParsedDay(int DayNumber, string Name, List<ParsedItem> Items);

public record ParsedProgram(string Name, List<ParsedDay> Days);

/// <summary>
/// Reads a program from a 3-column CSV (name, sets, reps), as exported from a spreadsheet:
/// <code>
/// Program:,,
/// Shape &amp; Tone,,
/// Day 1 - Legs,,
/// Walking lunges,5 set,10 rep
/// Leg press (wide),4 superset,10 rep      ← starts a superset…
/// Leg press (narrow),,10 rep              ← …joined by the rows below with no sets
/// Butterfly delts circle,3 set,dropset
/// 20min Cardio,,                          ← timed exercise
/// </code>
/// Day numbers may skip (the gaps are rest days). Pure function: no database, no files.
/// </summary>
public static partial class ProgramCsv
{
    [GeneratedRegex(@"^day\s*[-:.]?\s*(\d{1,3})\s*(?:[-:–]\s*(.*))?$", RegexOptions.IgnoreCase)]
    private static partial Regex DayHeader();

    [GeneratedRegex(@"^program\s*:\s*(.*)$", RegexOptions.IgnoreCase)]
    private static partial Regex ProgramHeader();

    [GeneratedRegex(@"^(\d+(?:[.,]\d+)?)\s*min(?:s|utes?)?\b\s*(.*)$", RegexOptions.IgnoreCase)]
    private static partial Regex Timed();

    [GeneratedRegex(@"^(\d{1,3})\s*(sets?|supersets?)?$", RegexOptions.IgnoreCase)]
    private static partial Regex SetsCell();

    [GeneratedRegex(@"^(\d{1,3})\s*(reps?)?$", RegexOptions.IgnoreCase)]
    private static partial Regex RepsCell();

    [GeneratedRegex(@"^drop\s*-?\s*sets?$", RegexOptions.IgnoreCase)]
    private static partial Regex DropsetCell();

    /// <summary>Parses the CSV. Returns the program, or the problems found (with line numbers).</summary>
    public static (ParsedProgram? Program, List<string> Errors) Parse(string csv, string fallbackName)
    {
        var errors = new List<string>();
        var days = new List<ParsedDay>();
        string? name = null;
        var expectName = false;

        ParsedDay? day = null;
        int? group = null; // superset currently being filled
        int? groupSets = null;
        var nextGroup = 1;

        var lines = csv.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
        var delimiter = DetectDelimiter(lines);
        for (var i = 0; i < lines.Length; i++)
        {
            var lineNo = i + 1;
            var cells = SplitLine(lines[i], delimiter);
            var first = Cell(cells, 0);
            var sets = Cell(cells, 1);
            var reps = Cell(cells, 2);

            if (first.Length == 0 && sets.Length == 0 && reps.Length == 0)
            {
                continue; // blank row
            }

            // ---- Header rows ----
            if (day is null && name is null)
            {
                if (expectName)
                {
                    name = first;
                    expectName = false;
                    continue;
                }
                if (ProgramHeader().Match(first) is { Success: true } header)
                {
                    var inline = header.Groups[1].Value.Trim();
                    if (inline.Length > 0) name = inline; else expectName = true;
                    continue;
                }
                if (first.Equals("workout", StringComparison.OrdinalIgnoreCase) || first.Equals("workouts", StringComparison.OrdinalIgnoreCase))
                {
                    continue; // sheet title
                }
            }

            if (sets.Length == 0 && reps.Length == 0 && DayHeader().Match(first) is { Success: true } dayMatch)
            {
                CloseDay(day, errors);
                var number = int.Parse(dayMatch.Groups[1].Value, CultureInfo.InvariantCulture);
                var dayName = dayMatch.Groups[2].Value.Trim();
                day = new ParsedDay(number, dayName.Length > 0 ? dayName : $"Day {number}", []);
                days.Add(day);
                group = null;
                nextGroup = 1;
                if (day.Name.Length > ProgramLimits.NameMaxLength)
                    errors.Add($"Line {lineNo}: the day name is longer than {ProgramLimits.NameMaxLength} characters.");
                continue;
            }

            // ---- Exercise rows ----
            if (day is null)
            {
                errors.Add($"Line {lineNo}: \"{first}\" comes before the first \"Day 1 - …\" row.");
                continue;
            }

            if (first.Length == 0)
            {
                errors.Add($"Line {lineNo}: the exercise name is empty.");
                continue;
            }
            if (first.Length > ProgramLimits.NameMaxLength)
            {
                errors.Add($"Line {lineNo}: the exercise name is longer than {ProgramLimits.NameMaxLength} characters.");
                continue;
            }

            // "20min Cardio" with no sets or reps: a timed exercise.
            if (sets.Length == 0 && reps.Length == 0 && Timed().Match(first) is { Success: true } timed)
            {
                var minutes = decimal.Parse(timed.Groups[1].Value.Replace(',', '.'), CultureInfo.InvariantCulture);
                var what = timed.Groups[2].Value.Trim();
                if (minutes is <= 0 or > 1440)
                {
                    errors.Add($"Line {lineNo}: the duration must be more than 0 and at most 1440 minutes.");
                    continue;
                }
                day.Items.Add(new ParsedItem(what.Length > 0 ? Capitalize(what) : "Cardio", null, null, minutes, false, null));
                group = null;
                continue;
            }

            int? itemSets;
            int? itemGroup = null;
            if (sets.Length == 0)
            {
                // Empty sets: this exercise belongs to the superset above.
                if (group is null)
                {
                    errors.Add($"Line {lineNo}: \"{first}\" has no sets. (Only the second exercise of a superset may leave sets empty.)");
                    continue;
                }
                itemSets = groupSets;
                itemGroup = group;
            }
            else if (SetsCell().Match(sets) is { Success: true } setsMatch)
            {
                itemSets = int.Parse(setsMatch.Groups[1].Value, CultureInfo.InvariantCulture);
                if (setsMatch.Groups[2].Value.StartsWith("super", StringComparison.OrdinalIgnoreCase))
                {
                    group = nextGroup++;
                    groupSets = itemSets;
                    itemGroup = group;
                }
                else
                {
                    group = null;
                }
            }
            else
            {
                errors.Add($"Line {lineNo}: couldn't read the sets \"{sets}\" (expected e.g. \"4 set\" or \"4 superset\").");
                continue;
            }

            int? itemReps = null;
            var dropset = false;
            if (reps.Length == 0)
            {
                // Allowed: reps left for the user to fill in.
            }
            else if (DropsetCell().IsMatch(reps))
            {
                dropset = true;
            }
            else if (RepsCell().Match(reps) is { Success: true } repsMatch)
            {
                itemReps = int.Parse(repsMatch.Groups[1].Value, CultureInfo.InvariantCulture);
            }
            else
            {
                errors.Add($"Line {lineNo}: couldn't read the reps \"{reps}\" (expected e.g. \"10 rep\" or \"dropset\").");
                continue;
            }

            if (itemSets is < 1 or > 50) errors.Add($"Line {lineNo}: sets must be between 1 and 50.");
            if (itemReps is < 1 or > 500) errors.Add($"Line {lineNo}: reps must be between 1 and 500.");

            day.Items.Add(new ParsedItem(first, itemSets, itemReps, null, dropset, itemGroup));
        }

        CloseDay(day, errors);

        if (days.Count == 0)
        {
            errors.Add("No days found. Each day starts with a row like \"Day 1 - Legs\".");
        }
        else if (days.Count > ProgramLimits.MaxDays)
        {
            errors.Add($"A program can have at most {ProgramLimits.MaxDays} days.");
        }

        name = string.IsNullOrWhiteSpace(name) ? fallbackName.Trim() : name.Trim();
        if (name.Length == 0) name = "Imported program";
        if (name.Length > ProgramLimits.NameMaxLength) name = name[..ProgramLimits.NameMaxLength];

        return errors.Count > 0 ? (null, errors) : (new ParsedProgram(name, days), errors);
    }

    /// <summary>End-of-day checks, plus: a "superset" with nobody joining it is just a normal exercise.</summary>
    private static void CloseDay(ParsedDay? day, List<string> errors)
    {
        if (day is null) return;

        if (day.Items.Count == 0)
            errors.Add($"Day {day.DayNumber} has no exercises.");
        if (day.Items.Count > ProgramLimits.MaxItemsPerDay)
            errors.Add($"Day {day.DayNumber} has more than {ProgramLimits.MaxItemsPerDay} exercises.");

        var single = day.Items
            .Where(i => i.SupersetGroup is not null)
            .GroupBy(i => i.SupersetGroup)
            .Where(g => g.Count() == 1)
            .Select(g => g.Key)
            .ToHashSet();
        for (var i = 0; i < day.Items.Count; i++)
        {
            if (single.Contains(day.Items[i].SupersetGroup))
                day.Items[i] = day.Items[i] with { SupersetGroup = null };
        }
    }

    private static string Cell(List<string> cells, int index) => index < cells.Count ? cells[index].Trim() : "";

    private static string Capitalize(string s) => s.Length == 0 ? s : char.ToUpperInvariant(s[0]) + s[1..];

    /// <summary>
    /// Excel in many European locales (Swedish included) saves CSV with semicolons. The first
    /// line that has either character (outside quotes) decides.
    /// </summary>
    private static char DetectDelimiter(string[] lines)
    {
        foreach (var line in lines)
        {
            var quoted = false;
            foreach (var c in line)
            {
                if (c == '"') quoted = !quoted;
                else if (!quoted && c is ',' or ';') return c;
            }
        }
        return ',';
    }

    /// <summary>Splits one CSV line, honouring "quoted, cells" and "" escapes.</summary>
    private static List<string> SplitLine(string line, char delimiter)
    {
        var cells = new List<string>();
        var current = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (quoted)
            {
                if (c == '"' && i + 1 < line.Length && line[i + 1] == '"') { current.Append('"'); i++; }
                else if (c == '"') quoted = false;
                else current.Append(c);
            }
            else if (c == '"') quoted = true;
            else if (c == delimiter) { cells.Add(current.ToString()); current.Clear(); }
            else current.Append(c);
        }
        cells.Add(current.ToString());
        return cells;
    }
}
