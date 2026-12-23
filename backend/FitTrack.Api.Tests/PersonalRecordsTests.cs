using FitTrack.Api.Data;
using FitTrack.Api.Records;

namespace FitTrack.Api.Tests;

public class PersonalRecordsTests
{
    private static readonly DateOnly Day = new(2026, 12, 1);

    private static WorkoutSession Workout(int day, params SessionEntry[] entries) => new()
    {
        Name = $"Day {day}", Date = Day.AddDays(day), Entries = [.. entries],
        CreatedAt = DateTimeOffset.UnixEpoch.AddDays(day),
    };

    private static SessionEntry Lift(string name, int sets, int reps, decimal? kg) =>
        new() { Name = name, Actual = new ItemTarget { Sets = sets, Reps = reps, WeightKg = kg } };

    private static SessionEntry Run(decimal km, decimal minutes) =>
        new() { Name = "Run", Actual = new ItemTarget { DistanceKm = km, DurationMinutes = minutes } };

    [Fact]
    public void The_first_time_is_not_a_record_but_beating_it_is()
    {
        var first = Workout(0, Lift("Bench press", 3, 10, 60));
        var better = Workout(2, Lift("bench press ", 3, 8, 65));

        Assert.Empty(PersonalRecords.SetIn(first.Id, [first, better]));
        var records = PersonalRecords.SetIn(better.Id, [first, better]);

        Assert.Equal(
            [(RecordKind.HeaviestWeight, 65m, 60m), (RecordKind.OneRepMax, 82.3m, 80m)],
            records.Select(r => (r.Kind, r.Value, r.Previous)));
        Assert.All(records, r => Assert.Equal("bench press", r.Exercise));
    }

    [Fact]
    public void A_tie_is_not_a_record_and_order_follows_the_date_not_when_it_was_logged()
    {
        var later = Workout(5, Lift("Squat", 1, 5, 100));
        var backdated = Workout(1, Lift("Squat", 1, 5, 100));
        backdated.CreatedAt = later.CreatedAt.AddDays(1); // logged afterwards, done earlier

        Assert.Empty(PersonalRecords.SetIn(later.Id, [later, backdated]));
        Assert.Empty(PersonalRecords.SetIn(backdated.Id, [later, backdated]));
    }

    [Fact]
    public void Volume_counts_the_whole_workout_and_reps_count_for_bodyweight_exercises()
    {
        WorkoutSession[] workouts =
        [
            Workout(0, Lift("Row", 3, 10, 40), Lift("Push-ups", 3, 15, null)),
            Workout(1, Lift("Row", 5, 10, 40), Lift("Push-ups", 2, 20, null)),
        ];

        var records = PersonalRecords.SetIn(workouts[1].Id, workouts);

        Assert.Contains(records, r => r is { Exercise: "Row", Kind: RecordKind.MostVolume, Value: 2000, Previous: 1200 });
        Assert.Contains(records, r => r is { Exercise: "Push-ups", Kind: RecordKind.MostReps, Value: 20, Previous: 15 });
        Assert.DoesNotContain(records, r => r.Kind == RecordKind.HeaviestWeight); // same 40 kg
    }

    [Fact]
    public void A_weighted_exercise_logged_once_without_weight_gets_no_reps_record()
    {
        WorkoutSession[] workouts =
        [
            Workout(0, Lift("Bench press", 3, 10, 60)),
            Workout(1, Lift("Bench press", 3, 8, null)),
            Workout(2, Lift("Bench press", 3, 12, null)),
        ];

        Assert.Empty(PersonalRecords.SetIn(workouts[2].Id, workouts));
        Assert.DoesNotContain(PersonalRecords.Current(workouts)[0].Records, r => r.Kind == RecordKind.MostReps);
    }

    [Fact]
    public void Runs_count_distance_and_pace_where_lower_is_better()
    {
        WorkoutSession[] workouts = [Workout(0, Run(5, 30)), Workout(1, Run(3, 16.5m)), Workout(2, Run(0.5m, 2))];

        Assert.Equal(
            [(RecordKind.FastestPace, 5.5m, 6m)],
            PersonalRecords.SetIn(workouts[1].Id, workouts).Select(r => (r.Kind, r.Value, r.Previous)));
        // Under 1 km doesn't count for pace, and it's not the longest.
        Assert.Empty(PersonalRecords.SetIn(workouts[2].Id, workouts));
    }

    [Fact]
    public void Heavy_sets_of_many_reps_give_no_one_rep_max()
    {
        WorkoutSession[] workouts = [Workout(0, Lift("Curl", 3, 10, 10)), Workout(1, Lift("Curl", 1, 20, 15))];
        var records = PersonalRecords.SetIn(workouts[1].Id, workouts);
        Assert.DoesNotContain(records, r => r.Kind == RecordKind.OneRepMax);
        Assert.Contains(records, r => r.Kind == RecordKind.HeaviestWeight);
    }

    [Fact]
    public void Sets_logged_one_by_one_use_the_best_set()
    {
        var focus = Workout(1);
        focus.Entries.Add(new SessionEntry
        {
            Name = "Deadlift",
            Sets = [new SetLog { Reps = 5, WeightKg = 100 }, new SetLog { Reps = 3, WeightKg = 110 }],
        });
        WorkoutSession[] workouts = [Workout(0, Lift("Deadlift", 1, 5, 100)), focus];

        var records = PersonalRecords.SetIn(focus.Id, workouts);
        Assert.Contains(records, r => r is { Kind: RecordKind.HeaviestWeight, Value: 110 });
        Assert.Contains(records, r => r is { Kind: RecordKind.OneRepMax, Value: 121 });
    }

    [Fact]
    public void Current_lists_each_exercise_best_with_the_latest_first()
    {
        WorkoutSession[] workouts =
        [
            Workout(0, Lift("Bench press", 3, 10, 60), new SessionEntry { Name = "Yoga flow", Actual = new ItemTarget { DurationMinutes = 20 } }),
            Workout(3, Lift("Bench press", 3, 10, 62.5m)),
            Workout(1, Run(5, 30)),
        ];
        workouts[2].InProgress = true; // not finished: ignored

        var current = PersonalRecords.Current(workouts);

        Assert.Equal(["Bench press", "Yoga flow"], current.Select(e => e.Exercise));
        var heaviest = current[0].Records.Single(r => r.Kind == RecordKind.HeaviestWeight);
        Assert.Equal((62.5m, Day.AddDays(3), 60m), (heaviest.Value, heaviest.Date, heaviest.Previous));
        Assert.Equal((RecordKind.LongestDuration, 20m, (decimal?)null), (current[1].Records[0].Kind, current[1].Records[0].Value, current[1].Records[0].Previous));
    }
}
