package fit

import (
	"encoding/json"
	"testing"
	"time"
)

// Helpers for the tests in this package: short ways to make workouts, and to compare results.

// same compares a result, written as JSON, with what it should be.
func same(t *testing.T, what string, got any, want string) {
	t.Helper()
	text, err := json.Marshal(got)
	if err != nil {
		t.Fatalf("%s: %v", what, err)
	}
	if string(text) != want {
		t.Errorf("%s:\n got %s\nwant %s", what, text, want)
	}
}

func these(values ...any) []any { return values }

// pick takes one thing out of every item, to compare just that.
func pick[V, R any](items []V, what func(V) R) []R {
	list := make([]R, len(items))
	for i, item := range items {
		list[i] = what(item)
	}
	return list
}

// find returns the only item that matches.
func find[V any](t *testing.T, items []V, matches func(V) bool) V {
	t.Helper()
	found := filter(items, matches)
	if len(found) != 1 {
		t.Fatalf("found %d items, expected 1 in %+v", len(found), items)
	}
	return found[0]
}

func ptr[T any](v T) *T { return &v }

// number is an optional number: "" is left out.
func number(s string) *Num {
	if s == "" {
		return nil
	}
	return ptr(Dec(s))
}

func workout(date Date, kind RoutineType, entries ...Entry) *Workout {
	return &Workout{
		ID: NewID(), Name: "Workout on " + date.String(), Type: kind, Date: date,
		CreatedAt: date.Time(), UpdatedAt: date.Time(), Entries: entries,
	}
}

func lift(name string, sets, reps int, kg string) Entry {
	return Entry{Name: name, Actual: Target{Sets: &sets, Reps: &reps, WeightKg: number(kg)}}
}

// timed is an exercise with a distance and/or a time.
func timed(name, km, minutes string) Entry {
	return Entry{Name: name, Actual: Target{DistanceKm: number(km), DurationMinutes: number(minutes)}}
}

func day(year int, month time.Month, d int) Date { return NewDate(year, month, d) }
