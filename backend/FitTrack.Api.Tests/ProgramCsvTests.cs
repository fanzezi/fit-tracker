using FitTrack.Api.Programs;

namespace FitTrack.Api.Tests;

/// <summary>Reading program CSVs, without a database.</summary>
public class ProgramCsvTests
{
    private const string Sample = """
        Workout,,
        ,,
        Program:,,
        shape & tone,,
        ,,
        day 1: LEGS,,
        Walking lunges,5 set,10 rep
        Straight deadlift,5 set ,12 rep
        ,,
        Day 2 - Chest/delts/arms,,
        Thruster,4set,10rep
        20min crosstrainer,,
        ,,
        Day 4 - Legs,,
        Leg press Wide stance,4superset,10rep
        leg press Narrow stance,,10rep
        Butterfly delts circle,3set,dropset
        Hip thrust,4 superset,10 rep
        ,,
        Day - 48,,
        Crunches,3set,15reps
        """;

    private static ParsedProgram ParseOk(string csv, string fallback = "file")
    {
        var (program, errors) = ProgramCsv.Parse(csv, fallback);
        Assert.Empty(errors);
        return program!;
    }

    [Fact]
    public void Reads_the_name_days_and_numbers()
    {
        var program = ParseOk(Sample);

        Assert.Equal("shape & tone", program.Name);
        Assert.Equal([1, 2, 4, 48], program.Days.Select(d => d.DayNumber));
        Assert.Equal(["LEGS", "Chest/delts/arms", "Legs", "Day 48"], program.Days.Select(d => d.Name));

        var lunges = program.Days[0].Items[0];
        Assert.Equal(("Walking lunges", 5, 10), (lunges.Name, lunges.Sets, lunges.Reps));
        Assert.Equal(12, program.Days[0].Items[1].Reps); // "5 set " with a trailing space
        Assert.Equal(15, program.Days[3].Items[0].Reps); // "15reps"
    }

    [Fact]
    public void Timed_rows_become_duration_exercises()
    {
        var cardio = ParseOk(Sample).Days[1].Items[1];

        Assert.Equal("Crosstrainer", cardio.Name);
        Assert.Equal(20m, cardio.DurationMinutes);
        Assert.Null(cardio.Sets);
        Assert.Null(cardio.Reps);
    }

    [Fact]
    public void Superset_rows_are_grouped_and_share_the_sets()
    {
        var legs = ParseOk(Sample).Days[2].Items;

        Assert.Equal(1, legs[0].SupersetGroup);
        Assert.Equal(1, legs[1].SupersetGroup);
        Assert.Equal(4, legs[1].Sets); // inherited from the first row of the superset
        Assert.Null(legs[2].SupersetGroup);
        Assert.Null(legs[3].SupersetGroup); // "superset" with nobody joining is a normal exercise
    }

    [Fact]
    public void Dropset_is_a_marker_not_a_number()
    {
        var item = ParseOk(Sample).Days[2].Items[2];

        Assert.True(item.Dropset);
        Assert.Equal(3, item.Sets);
        Assert.Null(item.Reps);
    }

    [Fact]
    public void Uses_the_file_name_when_the_csv_has_no_program_row()
    {
        var program = ParseOk("Day 1 - Full body,,\nSquat,3 set,10 rep", "My plan");
        Assert.Equal("My plan", program.Name);
    }

    [Fact]
    public void Reads_semicolon_separated_files_and_quoted_cells()
    {
        var program = ParseOk("Day 1 - Push;;\n\"Press, seated\";3 set;10 rep");
        Assert.Equal("Press, seated", program.Days[0].Items[0].Name);
    }

    [Theory]
    [InlineData("Day 1 - Legs,,\nSquat,lots,10 rep", "Line 2: couldn't read the sets \"lots\"")]
    [InlineData("Day 1 - Legs,,\nSquat,4 set,10per", "Line 2: couldn't read the reps \"10per\"")]
    [InlineData("Day 1 - Legs,,\nSquat,,10 rep", "Line 2: \"Squat\" has no sets")]
    [InlineData("Squat,4 set,10 rep", "Line 1: \"Squat\" comes before the first")]
    [InlineData("Day 1 - Legs,,\n,,\nDay 2 - Arms,,\nCurl,3 set,12 rep", "Day 1 has no exercises")]
    [InlineData("Workout,,\nhello,,", "No days found")]
    [InlineData("Day 1 - Legs,,\nSquat,99 set,10 rep", "Line 2: sets must be between 1 and 50")]
    public void Explains_what_is_wrong_with_line_numbers(string csv, string expected)
    {
        var (program, errors) = ProgramCsv.Parse(csv, "file");

        Assert.Null(program);
        Assert.Contains(errors, e => e.StartsWith(expected, StringComparison.Ordinal));
    }

    [Fact]
    public void The_built_in_shape_and_tone_file_reads_cleanly()
    {
        var csv = File.ReadAllText(Path.Combine(ProgramSeeder.BuiltInFolder, "shape-and-tone.csv"));

        var program = ParseOk(csv);

        Assert.Equal("Shape & Tone", program.Name);
        Assert.Equal(40, program.Days.Count); // day 1 … 55, 15 rest days
        Assert.Equal(55, program.Days[^1].DayNumber);
        Assert.Equal("Legs", program.Days[0].Name);
        var day22 = program.Days.Single(d => d.DayNumber == 22).Items;
        Assert.Equal(2, day22.Count(i => i.SupersetGroup == 1)); // leg press wide + narrow
        Assert.Equal(2, day22.Count(i => i.SupersetGroup == 2)); // straight + sumo deadlift
    }
}
