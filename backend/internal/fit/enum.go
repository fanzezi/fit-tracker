package fit

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5/pgtype"
)

// Enum is a fixed list of choices: a number in the code, its name in JSON ("Gym") and in the database.
// The list of names is a type of its own, so a mood can't be passed where a workout type is expected.
// The zero value is the first name.
type Enum[T interface{ names() []string }] int

func (e Enum[T]) list() []string {
	var t T
	return t.names()
}

func (e Enum[T]) String() string { return e.list()[e] }

func (e Enum[T]) MarshalText() ([]byte, error) { return []byte(e.String()), nil }

func (e *Enum[T]) UnmarshalText(b []byte) error {
	for i, name := range e.list() {
		if strings.EqualFold(name, string(b)) {
			*e = Enum[T](i)
			return nil
		}
	}
	return fmt.Errorf("%q is not one of %s", b, strings.Join(e.list(), ", "))
}

// UnmarshalJSON only accepts a name: no numbers and no null.
func (e *Enum[T]) UnmarshalJSON(b []byte) error {
	var s *string
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	if s == nil {
		return fmt.Errorf("null is not one of %s", strings.Join(e.list(), ", "))
	}
	return e.UnmarshalText([]byte(*s))
}

func (e *Enum[T]) ScanText(v pgtype.Text) error { return e.UnmarshalText([]byte(v.String)) }
func (e Enum[T]) TextValue() (pgtype.Text, error) {
	return pgtype.Text{String: e.String(), Valid: true}, nil
}

// all lists every choice, in order.
func all[T interface{ names() []string }]() []Enum[T] {
	var t T
	choices := make([]Enum[T], len(t.names()))
	for i := range choices {
		choices[i] = Enum[T](i)
	}
	return choices
}

type (
	routineTypes     struct{}
	goalMetrics      struct{}
	challengeMetrics struct{}
	suggestionBases  struct{}
	achievementKinds struct{}
	recordKinds      struct{}
	measurementKinds struct{}
	weightUnits      struct{}
	distanceUnits    struct{}
	themes           struct{}
	accents          struct{}
	backgrounds      struct{}
	textSizes        struct{}
	corners          struct{}
)

func (routineTypes) names() []string { return []string{"Gym", "Yoga", "Running", "Other"} }
func (goalMetrics) names() []string  { return []string{"Days", "Workouts", "DistanceKm", "Minutes"} }
func (challengeMetrics) names() []string {
	return []string{"Workouts", "ActiveDays", "DistanceKm", "Minutes", "VolumeKg", "MoodDays"}
}
func (suggestionBases) names() []string { return []string{"YourMonths", "Starter"} }
func (achievementKinds) names() []string {
	return []string{
		"Workouts", "StreakDays", "ActiveWeeks", "DistanceKm", "VolumeKg", "Minutes", "WorkoutTypes",
		"Exercises", "Records", "GoalWeeks", "GoalStreak", "ProgramWorkouts", "ProgramsCompleted",
		"FocusWorkouts", "MoodDays", "MoodStreak", "Weekends", "Comebacks", "Challenge",
	}
}
func (recordKinds) names() []string {
	return []string{
		"HeaviestWeight", "OneRepMax", "MostVolume", "MostReps", "LongestDistance", "FastestPace", "LongestDuration",
	}
}
func (measurementKinds) names() []string {
	return []string{"Weight", "BodyFat", "Waist", "Chest", "Hips", "Arms", "Thighs"}
}
func (weightUnits) names() []string   { return []string{"Kg", "Lb"} }
func (distanceUnits) names() []string { return []string{"Km", "Mi"} }
func (themes) names() []string        { return []string{"System", "Light", "Dark"} }
func (accents) names() []string {
	return []string{"Default", "Rose", "Green", "Ocean", "Violet", "Sunset", "Berry"}
}
func (backgrounds) names() []string {
	return []string{"Decorated", "Plain", "Aurora", "Dots", "Grid", "Ripples"}
}
func (textSizes) names() []string { return []string{"Small", "Medium", "Large"} }
func (corners) names() []string   { return []string{"Rounded", "Soft", "Square"} }

type (
	// RoutineType is the kind of workout.
	RoutineType = Enum[routineTypes]
	// GoalMetric is what a weekly goal counts.
	GoalMetric = Enum[goalMetrics]
	// ChallengeMetric is what a monthly challenge counts.
	ChallengeMetric = Enum[challengeMetrics]
	// SuggestionBasis tells where a suggested target comes from.
	SuggestionBasis = Enum[suggestionBases]
	// AchievementMetric is what an achievement counts. The app names them; the server only measures.
	AchievementMetric = Enum[achievementKinds]
	// RecordKind is a kind of personal record.
	RecordKind      = Enum[recordKinds]
	MeasurementKind = Enum[measurementKinds]
	WeightUnit      = Enum[weightUnits]
	DistanceUnit    = Enum[distanceUnits]
	Theme           = Enum[themes]
	Accent          = Enum[accents]
	Background      = Enum[backgrounds]
	TextSize        = Enum[textSizes]
	Corners         = Enum[corners]
)

const (
	Gym RoutineType = iota
	Yoga
	Running
	Other
)

const (
	GoalDays GoalMetric = iota
	GoalWorkouts
	GoalDistanceKm
	GoalMinutes
)

const (
	ChallengeWorkouts ChallengeMetric = iota
	ChallengeActiveDays
	ChallengeDistanceKm
	ChallengeMinutes
	ChallengeVolumeKg
	ChallengeMoodDays
)

const (
	YourMonths SuggestionBasis = iota // a bit more than your recent pace
	Starter                           // no history for this yet: a friendly first target
)

const (
	AchieveWorkouts    AchievementMetric = iota
	AchieveStreakDays                    // training days in a row (best)
	AchieveActiveWeeks                   // weeks in a row with at least one workout (best)
	AchieveDistanceKm
	AchieveVolumeKg
	AchieveMinutes
	AchieveWorkoutTypes    // different types tried
	AchieveExercises       // different exercises logged
	AchieveRecords         // personal records beaten (not first values)
	AchieveGoalWeeks       // weeks a goal was reached
	AchieveGoalStreak      // weeks in a row one goal was reached (best)
	AchieveProgramWorkouts // workouts done as a program day
	AchieveProgramsCompleted
	AchieveFocusWorkouts // workouts logged in focus mode
	AchieveMoodDays
	AchieveMoodStreak // days in a row with a mood check-in (best)
	AchieveWeekends   // weekends with a workout on both Saturday and Sunday
	AchieveComebacks  // workouts after a break of two weeks or more
	AchieveChallenge  // a monthly challenge completed (not in the catalog: one per month you pick one)
)

const (
	HeaviestWeight  RecordKind = iota // heaviest weight in one set (kg)
	OneRepMax                         // estimated one-rep max from a set of 1–12 reps (kg, Epley formula)
	MostVolume                        // most weight moved in one workout: reps × kg over all sets
	MostReps                          // most reps in one set without weight
	LongestDistance                   // longest distance in one workout (km)
	FastestPace                       // fastest pace over at least 1 km (minutes per km): lower is better
	LongestDuration                   // longest time on an exercise without distance (minutes)
)

const (
	MeasureWeight MeasurementKind = iota
	MeasureBodyFat
	MeasureWaist
	MeasureChest
	MeasureHips
	MeasureArms
	MeasureThighs
)

const MediumText TextSize = 1
