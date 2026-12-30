package fit

import (
	"fmt"
	"slices"
	"strings"
)

const (
	NotesMaxLength       = 2000
	MoodNoteMaxLength    = 500
	MaxSetsPerExercise   = 30
	DisplayNameMaxLength = 100
	PasskeyNameMaxLength = 100
	PhotoMaxBytes        = 512 * 1024
	maxGoalYearsAhead    = 5
)

// Errors collects what is wrong with a form, by field: "items[2].target.reps" → messages.
type Errors map[string][]string

func (e Errors) Add(field, format string, args ...any) {
	e[field] = append(e[field], fmt.Sprintf(format, args...))
}

// ExerciseInput is an exercise as sent by the browser: a name plus its numbers.
type ExerciseInput struct {
	Name   string
	Values Target
	Sets   []Set // logged one by one, instead of the sets, reps and weight in Values
}

type field struct {
	name     string
	value    func(Target) *Num
	min, max Num
	usedFor  []RoutineType
}

func fromInt(n *int) *Num {
	if n == nil {
		return nil
	}
	v := N(*n)
	return &v
}

// fields are the numbers an exercise can have, and which workouts they make sense for.
var fields = []field{
	{"sets", func(t Target) *Num { return fromInt(t.Sets) }, N(1), N(50), []RoutineType{Gym, Other}},
	{"reps", func(t Target) *Num { return fromInt(t.Reps) }, N(1), N(500), []RoutineType{Gym, Other}},
	{"weightKg", func(t Target) *Num { return t.WeightKg }, N(0), N(1000), []RoutineType{Gym, Other}},
	// Gym can include timed work such as "20 min cardio" on the cross trainer.
	{"durationMinutes", func(t Target) *Num { return t.DurationMinutes }, Dec("0.1"), N(maxMinutesInDay), []RoutineType{Gym, Yoga, Running, Other}},
	{"distanceKm", func(t Target) *Num { return t.DistanceKm }, Dec("0.01"), N(1000), []RoutineType{Running, Other}},
}

// CheckName checks the name of a routine or workout.
func (e Errors) CheckName(name string) {
	if name = strings.TrimSpace(name); name == "" {
		e.Add("name", "Name is required.")
	} else if Length(name) > NameMaxLength {
		e.Add("name", "Name can be at most %d characters.", NameMaxLength)
	}
}

func (e Errors) CheckNotes(notes *string) {
	if notes != nil && Length(*notes) > NotesMaxLength {
		e.Add("notes", "Notes can be at most %d characters.", NotesMaxLength)
	}
}

// CheckExercises applies the rules per kind of workout. Routines and logged workouts share them, so a plan
// and what was actually done follow the same rules. valuesKey names the numbers in the error keys:
// "target" for routines, "actual" for logged workouts.
func (e Errors) CheckExercises(kind RoutineType, items []ExerciseInput, valuesKey string) {
	if len(items) > MaxItems {
		e.Add("items", "At most %d exercises.", MaxItems)
	}
	for i, item := range items {
		prefix := fmt.Sprintf("items[%d]", i)
		if name := strings.TrimSpace(item.Name); name == "" {
			e.Add(prefix+".name", "Exercise name is required.")
		} else if Length(name) > NameMaxLength {
			e.Add(prefix+".name", "Exercise name can be at most %d characters.", NameMaxLength)
		}

		numbers := prefix + "." + valuesKey
		for _, f := range fields {
			value := f.value(item.Values)
			if value == nil {
				continue
			}
			if !slices.Contains(f.usedFor, kind) {
				e.Add(numbers+"."+f.name, "Not used for %s workouts.", kind)
			} else if value.Less(f.min) || f.max.Less(*value) {
				e.Add(numbers+"."+f.name, "Must be between %s and %s.", f.min, f.max)
			}
		}

		if len(item.Sets) > 0 {
			if kind != Gym && kind != Other {
				e.Add(prefix+".sets", "Not used for %s workouts.", kind)
			}
			e.CheckSets(item.Sets, prefix)
		}

		v := item.Values
		switch {
		case kind == Gym && v.DurationMinutes == nil && len(item.Sets) == 0: // a timed exercise needs no sets or reps
			if v.Sets == nil {
				e.Add(numbers+".sets", "Sets are required.")
			}
			if v.Reps == nil {
				e.Add(numbers+".reps", "Reps are required.")
			}
		case kind == Yoga && v.DurationMinutes == nil:
			e.Add(numbers+".durationMinutes", "Duration is required.")
		case kind == Running && v.DistanceKm == nil && v.DurationMinutes == nil:
			e.Add(numbers, "Set a distance, a duration, or both.")
		}
	}
}

// CheckSets checks sets logged one by one. key is where they are, such as "entries[0]".
func (e Errors) CheckSets(sets []Set, key string) {
	if len(sets) > MaxSetsPerExercise {
		e.Add(key+".sets", "At most %d sets per exercise.", MaxSetsPerExercise)
	}
	for i, s := range sets {
		set := fmt.Sprintf("%s.sets[%d]", key, i)
		if s.Reps == nil && s.DurationMinutes == nil {
			e.Add(set, "A set needs reps or a duration.")
		}
		if s.Reps != nil && (*s.Reps < 1 || *s.Reps > 500) {
			e.Add(set+".reps", "Must be between 1 and 500.")
		}
		if s.WeightKg != nil && (s.WeightKg.Less(N(0)) || N(1000).Less(*s.WeightKg)) {
			e.Add(set+".weightKg", "Must be between 0 and 1000.")
		}
		if s.DurationMinutes != nil && (!s.DurationMinutes.Positive() || N(maxMinutesInDay).Less(*s.DurationMinutes)) {
			e.Add(set+".durationMinutes", "Must be more than 0 and at most %d.", maxMinutesInDay)
		}
	}
}

// CheckGoal checks a new or changed goal. oldEnd is the end date it had, which may stay as it is.
func (e Errors) CheckGoal(g *Goal, oldEnd *Date, today Date) {
	lowest, highest, unit := N(1), N(10080), "minutes"
	switch g.Metric {
	case GoalDays:
		highest, unit = N(7), "days"
	case GoalWorkouts:
		highest, unit = N(50), "workouts"
	case GoalDistanceKm:
		lowest, highest, unit = Dec("0.1"), N(1000), "km"
	}
	if g.Target.Less(lowest) || highest.Less(g.Target) {
		e.Add("target", "Enter %s–%s %s a week.", lowest, highest, unit)
	} else if (g.Metric == GoalDays || g.Metric == GoalWorkouts) && !g.Target.HasAtMost(0) {
		e.Add("target", "Enter a whole number.")
	} else if !g.Target.HasAtMost(2) {
		e.Add("target", "Use at most 2 decimals.")
	}

	// Gym and yoga exercises have no distance, so such a goal could never be reached.
	if g.Metric == GoalDistanceKm && g.Type != nil && (*g.Type == Gym || *g.Type == Yoga) {
		e.Add("type", "Distance is only logged for running and other workouts.")
	}

	if g.EndDate != nil && (oldEnd == nil || *g.EndDate != *oldEnd) {
		if *g.EndDate < today {
			e.Add("endDate", "Pick today or a later day.")
		} else if *g.EndDate > today.AddYears(maxGoalYearsAhead) {
			e.Add("endDate", "Pick a day within %d years.", maxGoalYearsAhead)
		}
	}
}

// CheckChallenge checks the target of a challenge for this month.
func (e Errors) CheckChallenge(metric ChallengeMetric, target Num, month Date) {
	limit := LimitsOf(metric, month)
	if target.Less(limit.Min) || limit.Max.Less(target) {
		e.Add("target", "Enter %s–%s %s.", limit.Min.Grouped(), limit.Max.Grouped(), limit.Unit)
	} else if limit.Whole && !target.HasAtMost(0) {
		e.Add("target", "Enter a whole number.")
	} else if !target.HasAtMost(2) {
		e.Add("target", "Use at most 2 decimals.")
	}
}

// CheckMeasurements checks the measurements of one day.
func (e Errors) CheckMeasurements(date Date, values map[MeasurementKind]Num, today Date) {
	e.checkDay(date, today, NewDate(1900, 1, 1), "You can't log a measurement for a future day.")
	if len(values) == 0 {
		e.Add("values", "Fill in at least one measurement.")
	}
	for kind, value := range values {
		lowest, highest, unit := N(10), N(250), "cm"
		switch kind {
		case MeasureWeight:
			lowest, highest, unit = N(20), N(400), "kg"
		case MeasureBodyFat:
			lowest, highest, unit = N(2), N(75), "%"
		}
		if value.Less(lowest) || highest.Less(value) {
			e.Add("values."+kind.String(), "Must be between %s %s and %s %s.", lowest, unit, highest, unit)
		}
	}
}

// CheckMood checks the mood of one day.
func (e Errors) CheckMood(date Date, score int, note *string, today Date) {
	e.checkDay(date, today, NewDate(2000, 1, 1), "You can't log a mood for a future day.")
	if score < 1 || score > 5 {
		e.Add("score", "Pick a mood from 1 to 5.")
	}
	if note != nil && Length(strings.TrimSpace(*note)) > MoodNoteMaxLength {
		e.Add("note", "Note can be at most %d characters.", MoodNoteMaxLength)
	}
}

// CheckWorkoutDate checks the day of a logged workout.
func (e Errors) CheckWorkoutDate(date, today Date) {
	e.checkDay(date, today, NewDate(2000, 1, 1), "You can't log a workout for a future day.")
}

func (e Errors) checkDay(date, today, earliest Date, future string) {
	if date > LatestDate(today) {
		e.Add("date", "%s", future)
	} else if date < earliest {
		e.Add("date", "That date is too far in the past.")
	}
}

// CheckProfile checks the name and body details.
func (e Errors) CheckProfile(name string, heightCm *Num, birthDate *Date, today Date) {
	if name = strings.TrimSpace(name); name == "" {
		e.Add("displayName", "Enter a name.")
	} else if Length(name) > DisplayNameMaxLength {
		e.Add("displayName", "At most %d characters.", DisplayNameMaxLength)
	}
	if heightCm != nil && (heightCm.Less(N(50)) || N(275).Less(*heightCm)) {
		e.Add("heightCm", "Height must be between 50 and 275 cm.")
	}
	if birthDate != nil && (*birthDate > today || *birthDate < NewDate(1900, 1, 1)) {
		e.Add("birthDate", "Enter a real birthday.")
	}
}

// LatestDate is the last day that can be logged. The server runs on UTC but people don't: someone in New
// Zealand is already a day ahead. So allow one day past the UTC date, and nothing further.
func LatestDate(utcToday Date) Date { return utcToday + 1 }

// LocalToday is the browser's day, kept within a day of UTC: no real time zone is further off.
func LocalToday(browser *Date, utcToday Date) Date {
	if browser == nil {
		return utcToday
	}
	return min(max(*browser, utcToday-1), utcToday+1)
}
