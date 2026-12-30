package garmin

import (
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

// Activity is what FitTrack uses of a Garmin activity. Garmin sends much more, such as where you were.
type Activity struct {
	ID    int64  `json:"activityId"`
	Title string `json:"activityName"`
	Start string `json:"startTimeLocal"` // "2026-08-31 17:01:18", where you were
	Kind  struct {
		Key string `json:"typeKey"` // "trail_running"
	} `json:"activityType"`
	Meters  *fit.Num `json:"distance"`
	Seconds *fit.Num `json:"duration"`
}

// Day is the day you did it.
func (a *Activity) Day() (fit.Date, error) {
	day, _, _ := strings.Cut(a.Start, " ")
	return fit.ParseDate(day)
}

// Type is the kind of workout it is in FitTrack.
func (a *Activity) Type() fit.RoutineType {
	words := strings.Split(a.Kind.Key, "_")
	switch {
	case a.Kind.Key == "strength_training":
		return fit.Gym
	case slices.Contains(words, "yoga"):
		return fit.Yoga
	case slices.Contains(words, "running"), slices.Contains(words, "run"):
		return fit.Running
	}
	return fit.Other
}

var version = regexp.MustCompile(`_v\d+$`)

// Exercise is the kind of activity in words: "stand_up_paddleboarding_v2" becomes "Stand up paddleboarding".
func (a *Activity) Exercise() string {
	words := []rune(strings.TrimSpace(strings.ReplaceAll(version.ReplaceAllString(a.Kind.Key, ""), "_", " ")))
	if len(words) == 0 {
		return "Activity"
	}
	words[0] = unicode.ToUpper(words[0])
	return fit.Shorten(string(words), fit.NameMaxLength)
}

// Name is the title it has at Garmin, or else the kind of activity.
func (a *Activity) Name() string {
	if title := strings.TrimSpace(a.Title); title != "" {
		return fit.Shorten(title, fit.NameMaxLength)
	}
	return a.Exercise()
}

// Values are the distance and time. What is missing, or rounds to nothing, is left out. Four decimals of a
// minute keep the seconds right.
func (a *Activity) Values() fit.Target {
	return fit.Target{DistanceKm: divided(a.Meters, 1000, 2), DurationMinutes: divided(a.Seconds, 60, 4)}
}

func divided(n *fit.Num, by, decimals int) *fit.Num {
	if n == nil {
		return nil
	}
	v := n.Div(fit.N(by)).RoundHalfUp(decimals)
	if !v.Positive() {
		return nil
	}
	return &v
}

// Workout is the activity as a FitTrack workout, without an id or owner. It is nil when it can't be one:
// strength training (Garmin only gives totals, not the sets), or without a time and distance.
func (a *Activity) Workout(today fit.Date) *fit.Workout {
	day, err := a.Day()
	kind, values := a.Type(), a.Values()
	if err != nil || kind == fit.Gym || (values.DistanceKm == nil && values.DurationMinutes == nil) {
		return nil
	}
	if kind == fit.Yoga {
		values.DistanceKm = nil // not used for yoga
	}
	errs := fit.Errors{}
	errs.CheckWorkoutDate(day, today)
	errs.CheckExercises(kind, []fit.ExerciseInput{{Name: a.Exercise(), Values: values}}, "actual")
	if len(errs) > 0 {
		return nil
	}
	return &fit.Workout{
		Name: a.Name(), Type: kind, Date: day,
		Entries: []fit.Entry{{ID: fit.NewID(), Name: a.Exercise(), Actual: values}},
	}
}
