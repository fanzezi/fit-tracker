package fit

import (
	"cmp"
	"slices"
	"strings"

	"github.com/google/uuid"
)

// ExerciseSummary is one exercise you have logged, for the list of all exercises.
type ExerciseSummary struct {
	Name        string      `json:"name"`
	Type        RoutineType `json:"type"`
	TimesLogged int         `json:"timesLogged"`
	FirstDate   Date        `json:"firstDate"`
	LastDate    Date        `json:"lastDate"`
	// The weight in the latest workout with it (the heaviest set); null when that one had none.
	LastWeightKg *Num `json:"lastWeightKg"`
}

// ExercisePart is an exercise as done in one workout: one line ("4 × 8 · 60 kg") or set by set.
type ExercisePart struct {
	Actual Target `json:"actual"`
	Sets   []Set  `json:"sets"`
}

// ExerciseSession is an exercise in one workout: what you did, its best numbers, and the records it set.
type ExerciseSession struct {
	WorkoutID   uuid.UUID          `json:"workoutId"`
	WorkoutName string             `json:"workoutName"`
	Date        Date               `json:"date"`
	Type        RoutineType        `json:"type"`
	Parts       []ExercisePart     `json:"parts"`
	Values      map[RecordKind]Num `json:"values"`
	NewRecords  []RecordKind       `json:"newRecords"`
}

// ExerciseHistory is everything about one exercise. Sessions newest first.
type ExerciseHistory struct {
	Name     string            `json:"name"`
	Records  []PersonalRecord  `json:"records"`
	Sessions []ExerciseSession `json:"sessions"`
}

// ListExercises lists all exercises, the one done most recently first.
func ListExercises(workouts []*Workout) []ExerciseSummary {
	list := []ExerciseSummary{}
	entries := allEntries(finishedInOrder(workouts))
	for _, g := range groupBy(entries, func(d done) string { return ExerciseKey(d.entry.Name) }) {
		latest := newestOf(g.items)
		list = append(list, ExerciseSummary{
			Name:         strings.TrimSpace(latest.entry.Name),
			Type:         latest.workout.Type,
			TimesLogged:  len(groupBy(g.items, func(d done) uuid.UUID { return d.workout.ID })),
			FirstDate:    g.items[0].workout.Date,
			LastDate:     latest.workout.Date,
			LastWeightKg: latest.entry.Actual.WeightKg,
		})
	}
	slices.SortStableFunc(list, func(a, b ExerciseSummary) int {
		return cmp.Or(cmp.Compare(b.LastDate, a.LastDate), compareNames(a.Name, b.Name))
	})
	return list
}

// HistoryOf is one exercise's history, or nil when it was never logged.
func HistoryOf(name string, workouts []*Workout) *ExerciseHistory {
	key := ExerciseKey(name)
	mine := filter(allEntries(finishedInOrder(workouts)), func(d done) bool { return ExerciseKey(d.entry.Name) == key })
	if len(mine) == 0 {
		return nil
	}

	weighted := weightedExercises(workouts)[key]
	newRecords := map[uuid.UUID][]RecordKind{}
	for _, i := range improvements(workouts) {
		if i.previous != nil && ExerciseKey(i.exercise) == key {
			newRecords[i.workout.ID] = append(newRecords[i.workout.ID], i.kind)
		}
	}

	history := &ExerciseHistory{
		Name:    strings.TrimSpace(newestOf(mine).entry.Name),
		Records: []PersonalRecord{},
	}
	for _, r := range CurrentRecords(workouts) {
		if ExerciseKey(r.Exercise) == key {
			history.Records = r.Records
		}
	}

	for _, g := range groupBy(mine, func(d done) *Workout { return d.workout }) {
		s := ExerciseSession{
			WorkoutID:   g.key.ID,
			WorkoutName: g.key.Name,
			Date:        g.key.Date,
			Type:        g.key.Type,
			Values:      map[RecordKind]Num{},
			NewRecords:  append([]RecordKind{}, newRecords[g.key.ID]...),
		}
		for _, d := range g.items {
			s.Parts = append(s.Parts, ExercisePart{d.entry.Actual, append([]Set{}, d.entry.Sets...)})
		}
		for _, m := range bestOf(g.items) {
			if !(weighted && m.kind == MostReps) {
				s.Values[m.kind] = m.value
			}
		}
		history.Sessions = append(history.Sessions, s)
	}
	slices.Reverse(history.Sessions) // newest first
	return history
}
