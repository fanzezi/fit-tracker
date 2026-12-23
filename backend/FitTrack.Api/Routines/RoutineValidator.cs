using FitTrack.Api.Data;

namespace FitTrack.Api.Routines;

/// <summary>Collects validation errors keyed by field path, e.g. "items[2].target.reps".</summary>
public sealed class ErrorBag
{
    private readonly Dictionary<string, List<string>> _errors = new();

    public int Count => _errors.Count;

    public void Add(string key, string message)
    {
        if (!_errors.TryGetValue(key, out var list))
        {
            _errors[key] = list = [];
        }
        list.Add(message);
    }

    public Dictionary<string, string[]> ToDictionary() =>
        _errors.ToDictionary(e => e.Key, e => e.Value.ToArray());
}

/// <summary>An exercise as sent by the client: a name plus its numbers (target or actual).</summary>
public readonly record struct ExerciseInput(string? Name, TargetDto? Values);

/// <summary>
/// Checks routines before they are saved. The exercise rules are shared with logged
/// workouts (see <see cref="ValidateExercises"/>), so a plan and what was actually done
/// follow the same per-type rules.
/// </summary>
public static class RoutineValidator
{
    private enum Field { Sets, Reps, WeightKg, DurationMinutes, DistanceKm }

    /// <summary>Which numbers make sense for each routine type.</summary>
    private static readonly Dictionary<RoutineType, Field[]> AllowedFields = new()
    {
        // Gym can include timed work such as "20 min cardio" on the cross trainer.
        [RoutineType.Gym] = [Field.Sets, Field.Reps, Field.WeightKg, Field.DurationMinutes],
        [RoutineType.Yoga] = [Field.DurationMinutes],
        [RoutineType.Running] = [Field.DistanceKm, Field.DurationMinutes],
        [RoutineType.Other] = [Field.Sets, Field.Reps, Field.WeightKg, Field.DurationMinutes, Field.DistanceKm],
    };

    public static Dictionary<string, string[]> Validate(SaveRoutineRequest request)
    {
        var errors = new ErrorBag();
        ValidateName(request.Name, errors);
        ValidateNotes(request.Notes, errors);

        if (!Enum.IsDefined(request.Type))
        {
            errors.Add("type", "Unknown routine type.");
            return errors.ToDictionary(); // exercise rules depend on the type
        }

        var items = (request.Items ?? []).Select(i => new ExerciseInput(i.Name, i.Target)).ToList();
        ValidateExercises(request.Type, items, "target", errors);
        return errors.ToDictionary();
    }

    public static void ValidateName(string? name, ErrorBag errors)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            errors.Add("name", "Name is required.");
        }
        else if (name.Trim().Length > RoutineLimits.NameMaxLength)
        {
            errors.Add("name", $"Name can be at most {RoutineLimits.NameMaxLength} characters.");
        }
    }

    public static void ValidateNotes(string? notes, ErrorBag errors)
    {
        if (notes?.Length > RoutineLimits.NotesMaxLength)
        {
            errors.Add("notes", $"Notes can be at most {RoutineLimits.NotesMaxLength} characters.");
        }
    }

    /// <summary>
    /// Per-exercise rules. <paramref name="valuesKey"/> names the numbers in error keys:
    /// "target" for routines, "actual" for logged workouts.
    /// </summary>
    public static void ValidateExercises(
        RoutineType type, IReadOnlyList<ExerciseInput> items, string valuesKey, ErrorBag errors)
    {
        if (items.Count > RoutineLimits.MaxItems)
        {
            errors.Add("items", $"At most {RoutineLimits.MaxItems} exercises.");
        }

        var allowed = AllowedFields[type];
        for (var i = 0; i < items.Count; i++)
        {
            var prefix = $"items[{i}]";
            var (name, values) = items[i];

            if (string.IsNullOrWhiteSpace(name))
            {
                errors.Add($"{prefix}.name", "Exercise name is required.");
            }
            else if (name.Trim().Length > RoutineLimits.NameMaxLength)
            {
                errors.Add($"{prefix}.name", $"Exercise name can be at most {RoutineLimits.NameMaxLength} characters.");
            }

            var t = values ?? new TargetDto();
            var numbers = new Dictionary<Field, decimal?>
            {
                [Field.Sets] = t.Sets,
                [Field.Reps] = t.Reps,
                [Field.WeightKg] = t.WeightKg,
                [Field.DurationMinutes] = t.DurationMinutes,
                [Field.DistanceKm] = t.DistanceKm,
            };

            foreach (var (field, value) in numbers)
            {
                if (value is null)
                {
                    continue;
                }

                var key = $"{prefix}.{valuesKey}.{Camel(field)}";
                if (!allowed.Contains(field))
                {
                    errors.Add(key, $"Not used for {type} workouts.");
                    continue;
                }

                var (min, max) = Range(field);
                if (value < min || value > max)
                {
                    errors.Add(key, $"Must be between {min} and {max}.");
                }
            }

            switch (type)
            {
                case RoutineType.Gym when t.DurationMinutes is null: // a timed exercise needs no sets/reps
                    if (t.Sets is null) errors.Add($"{prefix}.{valuesKey}.sets", "Sets are required.");
                    if (t.Reps is null) errors.Add($"{prefix}.{valuesKey}.reps", "Reps are required.");
                    break;
                case RoutineType.Yoga:
                    if (t.DurationMinutes is null) errors.Add($"{prefix}.{valuesKey}.durationMinutes", "Duration is required.");
                    break;
                case RoutineType.Running:
                    if (t.DistanceKm is null && t.DurationMinutes is null)
                        errors.Add($"{prefix}.{valuesKey}", "Set a distance, a duration, or both.");
                    break;
            }
        }
    }

    private static (decimal Min, decimal Max) Range(Field field) => field switch
    {
        Field.Sets => (1, 50),
        Field.Reps => (1, 500),
        Field.WeightKg => (0, 1000),
        Field.DurationMinutes => (0.1m, 1440),
        Field.DistanceKm => (0.01m, 1000),
        _ => throw new ArgumentOutOfRangeException(nameof(field)),
    };

    private static string Camel(Field field)
    {
        var name = field.ToString();
        return char.ToLowerInvariant(name[0]) + name[1..];
    }
}
