package fit

import (
	"cmp"
	"slices"
	"strings"

	"github.com/google/uuid"
)

type FavouriteExercise struct {
	Name        string `json:"name"`
	TimesLogged int    `json:"timesLogged"`
}

// Lifetime holds the all-time numbers for the profile page.
type Lifetime struct {
	TotalWorkouts     int                `json:"totalWorkouts"`
	ActiveDays        int                `json:"activeDays"`
	FirstWorkout      *Date              `json:"firstWorkout"`
	TotalMinutes      Num                `json:"totalMinutes"`
	TotalDistanceKm   Num                `json:"totalDistanceKm"`
	TotalVolumeKg     Num                `json:"totalVolumeKg"`
	TotalSets         int                `json:"totalSets"`
	LongestStreakDays int                `json:"longestStreakDays"`
	CurrentStreakDays int                `json:"currentStreakDays"`
	FavouriteType     *RoutineType       `json:"favouriteType"`
	FavouriteExercise *FavouriteExercise `json:"favouriteExercise"`
}

// ComputeLifetime works out the all-time numbers from one user's finished workouts.
func ComputeLifetime(workouts []*Workout, today Date) Lifetime {
	ordered := finishedInOrder(workouts)
	days := uniqueDays(datesOf(ordered))
	stats := Lifetime{
		TotalWorkouts:     len(ordered),
		ActiveDays:        len(days),
		TotalMinutes:      sum(ordered, (*Workout).Minutes),
		TotalDistanceKm:   sum(ordered, (*Workout).DistanceKm),
		TotalVolumeKg:     sum(ordered, (*Workout).VolumeKg),
		CurrentStreakDays: currentStreak(days, today),
		FavouriteExercise: favouriteExercise(ordered),
	}
	if len(days) > 0 {
		stats.FirstWorkout = &days[0]
	}
	for _, d := range allEntries(ordered) {
		// Sets with reps only: a run or a timed pose is not a "set".
		stats.TotalSets += count(d.entry.AsSets(), func(s Set) bool { return s.Reps != nil })
	}
	run := 0
	for i, day := range days {
		if i > 0 && day == days[i-1]+1 {
			run++
		} else {
			run = 1
		}
		stats.LongestStreakDays = max(stats.LongestStreakDays, run)
	}

	// The type done most often; when tied, the one done last.
	byType := groupBy(ordered, func(w *Workout) RoutineType { return w.Type })
	if len(byType) > 0 {
		favourite := slices.MaxFunc(byType, func(a, b group[RoutineType, *Workout]) int {
			return cmp.Or(cmp.Compare(len(a.items), len(b.items)), cmp.Compare(lastDate(a.items), lastDate(b.items)))
		})
		stats.FavouriteType = &favourite.key
	}
	return stats
}

func lastDate(ordered []*Workout) Date { return ordered[len(ordered)-1].Date }

// currentStreak is the days in a row up to today. Not training yet today doesn't break it; missing
// yesterday does.
func currentStreak(days []Date, today Date) int {
	days = filter(days, func(d Date) bool { return d <= today })
	if len(days) == 0 || days[len(days)-1] < today-1 {
		return 0
	}
	run := 1
	for i := len(days) - 1; i > 0 && days[i-1] == days[i]-1; i-- {
		run++
	}
	return run
}

// favouriteExercise is the exercise in the most workouts, named as in the latest of them. Tied: the most recent.
func favouriteExercise(ordered []*Workout) *FavouriteExercise {
	entries := filter(allEntries(ordered), func(d done) bool { return ExerciseKey(d.entry.Name) != "" })
	var best *FavouriteExercise
	var bestLast Date
	for _, g := range groupBy(entries, func(d done) string { return ExerciseKey(d.entry.Name) }) {
		latest := g.items[len(g.items)-1]
		times := len(groupBy(g.items, func(d done) uuid.UUID { return d.workout.ID }))
		if best == nil || cmp.Or(cmp.Compare(times, best.TimesLogged), cmp.Compare(latest.workout.Date, bestLast)) > 0 {
			best, bestLast = &FavouriteExercise{strings.TrimSpace(latest.entry.Name), times}, latest.workout.Date
		}
	}
	return best
}
