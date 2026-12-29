package fit

import (
	"cmp"
	"slices"
	"strings"

	"github.com/google/uuid"
)

// Personal records are worked out from the finished workouts, in the order they were done. Nothing is
// stored, so editing or deleting a workout keeps them right. The first time you do something is not
// celebrated: there was nothing to beat yet.

// maxRepsForOneRepMax: the Epley formula gets unreliable above about 12 reps.
const maxRepsForOneRepMax = 12

// NewRecord is a record set in one workout, and the best it beat.
type NewRecord struct {
	Exercise string     `json:"exercise"`
	Kind     RecordKind `json:"kind"`
	Value    Num        `json:"value"`
	Previous Num        `json:"previous"`
}

// PersonalRecord is your best for one kind, and the workout where you set it.
type PersonalRecord struct {
	Kind        RecordKind `json:"kind"`
	Value       Num        `json:"value"`
	Date        Date       `json:"date"`
	WorkoutID   uuid.UUID  `json:"workoutId"`
	WorkoutName string     `json:"workoutName"`
	Previous    *Num       `json:"previous"`
}

type ExerciseRecords struct {
	Exercise   string           `json:"exercise"`
	LatestDate Date             `json:"latestDate"`
	Records    []PersonalRecord `json:"records"`
}

// improvement is a new best. previous is nil for the first value ever.
type improvement struct {
	workout  *Workout
	exercise string
	kind     RecordKind
	value    Num
	previous *Num
}

type measured struct {
	kind  RecordKind
	value Num
}

// improvements lists every new best, oldest first.
func improvements(workouts []*Workout) []improvement {
	finished := finishedInOrder(workouts)
	// Reps without weight only count for bodyweight exercises: a bench press once logged
	// without its weight shouldn't get a "most reps" record.
	weighted := weightedExercises(finished)

	type exerciseKind struct {
		exercise string
		kind     RecordKind
	}
	best := map[exerciseKind]Num{}
	var result []improvement
	for _, w := range finished {
		// One exercise can appear twice in a workout: its best counts once.
		for _, exercise := range groupBy(allEntries([]*Workout{w}), func(d done) string { return ExerciseKey(d.entry.Name) }) {
			name := strings.TrimSpace(exercise.items[0].entry.Name)
			for _, m := range bestOf(exercise.items) {
				if m.kind == MostReps && weighted[exercise.key] {
					continue
				}
				key := exerciseKind{exercise.key, m.kind}
				old, known := best[key]
				if known && !better(m.kind, m.value, old) {
					continue
				}
				best[key] = m.value
				i := improvement{workout: w, exercise: name, kind: m.kind, value: m.value}
				if known {
					i.previous = &old
				}
				result = append(result, i)
			}
		}
	}
	return result
}

func better(kind RecordKind, value, old Num) bool {
	if kind == FastestPace {
		return value.Less(old)
	}
	return old.Less(value)
}

// RecordsSetIn lists the records a workout set, at the time it was done.
func RecordsSetIn(workoutID uuid.UUID, workouts []*Workout) []NewRecord {
	records := []NewRecord{}
	for _, i := range improvements(workouts) {
		if i.workout.ID == workoutID && i.previous != nil {
			records = append(records, NewRecord{i.exercise, i.kind, i.value, *i.previous})
		}
	}
	return records
}

// CurrentRecords lists your bests per exercise, the exercise with the latest record first.
func CurrentRecords(workouts []*Workout) []ExerciseRecords {
	list := []ExerciseRecords{}
	for _, exercise := range groupBy(improvements(workouts), func(i improvement) string { return ExerciseKey(i.exercise) }) {
		r := ExerciseRecords{Exercise: exercise.items[len(exercise.items)-1].exercise}
		for _, kind := range groupBy(exercise.items, func(i improvement) RecordKind { return i.kind }) {
			i := kind.items[len(kind.items)-1]
			r.Records = append(r.Records, PersonalRecord{i.kind, i.value, i.workout.Date, i.workout.ID, i.workout.Name, i.previous})
			r.LatestDate = max(r.LatestDate, i.workout.Date)
		}
		slices.SortFunc(r.Records, func(a, b PersonalRecord) int { return cmp.Compare(a.Kind, b.Kind) })
		list = append(list, r)
	}
	slices.SortStableFunc(list, func(a, b ExerciseRecords) int {
		return cmp.Or(cmp.Compare(b.LatestDate, a.LatestDate), compareNames(a.Exercise, b.Exercise))
	})
	return list
}

func oneRepMax(kg Num, reps int) Num {
	if reps == 1 {
		return kg
	}
	return kg.Mul(N(1).Add(N(reps).Div(N(30)))).RoundEven(1)
}

// weightedExercises are the exercises (by ExerciseKey) ever logged with a weight.
func weightedExercises(workouts []*Workout) map[string]bool {
	weighted := map[string]bool{}
	for _, d := range allEntries(workouts) {
		if slices.ContainsFunc(d.entry.AsSets(), func(s Set) bool { return orZero(s.WeightKg).Positive() }) {
			weighted[ExerciseKey(d.entry.Name)] = true
		}
	}
	return weighted
}

// bestOf is the best of each kind in these entries (one exercise in one workout).
func bestOf(entries []done) []measured {
	var all []measured
	for _, d := range entries {
		all = append(all, measure(d.entry)...)
	}
	var best []measured
	for _, kind := range groupBy(all, func(m measured) RecordKind { return m.kind }) {
		top := kind.items[0]
		for _, m := range kind.items {
			if better(m.kind, m.value, top.value) {
				top = m
			}
		}
		best = append(best, top)
	}
	return best
}

func measure(e *Entry) []measured {
	var result []measured
	var heaviest, oneRep Num
	hasWeight, hasOneRep, mostReps := false, false, 0
	for _, s := range e.AsSets() {
		if s.Reps == nil || *s.Reps <= 0 {
			continue
		}
		reps, kg := *s.Reps, orZero(s.WeightKg)
		if !kg.Positive() {
			mostReps = max(mostReps, reps)
			continue
		}
		hasWeight = true
		heaviest = maxOf(heaviest, kg)
		if reps <= maxRepsForOneRepMax {
			hasOneRep = true
			oneRep = maxOf(oneRep, oneRepMax(kg, reps))
		}
	}

	if hasWeight {
		result = append(result, measured{HeaviestWeight, heaviest}, measured{MostVolume, e.VolumeKg()})
		if hasOneRep {
			result = append(result, measured{OneRepMax, oneRep})
		}
	} else if mostReps > 0 {
		result = append(result, measured{MostReps, N(mostReps)})
	}

	km, minutes := orZero(e.Actual.DistanceKm), orZero(e.Actual.DurationMinutes)
	if km.Positive() {
		result = append(result, measured{LongestDistance, km})
		if !km.Less(N(1)) && minutes.Positive() {
			result = append(result, measured{FastestPace, minutes.Div(km).RoundEven(2)})
		}
	} else if minutes.Positive() {
		result = append(result, measured{LongestDuration, minutes})
	}
	return result
}
