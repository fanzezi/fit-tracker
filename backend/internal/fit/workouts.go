package fit

import (
	"cmp"
	"slices"
	"strings"

	"github.com/google/uuid"
)

// AsSets is an exercise as a list of sets. Logged set by set: the sets themselves. Logged as one line
// ("4 × 8 × 60 kg"): that many identical sets (a missing set count counts as one).
func (e *Entry) AsSets() []Set {
	if len(e.Sets) > 0 {
		return e.Sets
	}
	a := e.Actual
	if a.Reps == nil && a.WeightKg == nil {
		if a.DurationMinutes == nil {
			return nil
		}
		return []Set{{DurationMinutes: a.DurationMinutes}}
	}
	n := 1
	if a.Sets != nil {
		n = *a.Sets
	}
	return slices.Repeat([]Set{{Reps: a.Reps, WeightKg: a.WeightKg}}, n)
}

// VolumeKg is the weight moved: reps × kg, summed over the sets.
func (e *Entry) VolumeKg() Num {
	return sum(e.AsSets(), func(s Set) Num {
		if s.Reps == nil || s.WeightKg == nil {
			return Num{}
		}
		return N(*s.Reps).Mul(*s.WeightKg)
	})
}

// TotalReps is all reps over all sets.
func (e *Entry) TotalReps() int {
	total := 0
	for _, s := range e.AsSets() {
		if s.Reps != nil {
			total += *s.Reps
		}
	}
	return total
}

func (w *Workout) total(amount func(*Entry) Num) Num {
	var t Num
	for i := range w.Entries {
		t = t.Add(amount(&w.Entries[i]))
	}
	return t
}

func (w *Workout) VolumeKg() Num { return w.total((*Entry).VolumeKg) }
func (w *Workout) DistanceKm() Num {
	return w.total(func(e *Entry) Num { return orZero(e.Actual.DistanceKm) })
}
func (w *Workout) Minutes() Num {
	return w.total(func(e *Entry) Num { return orZero(e.Actual.DurationMinutes) })
}

// FromFocusMode tells whether the workout was logged in focus mode. Sets alone don't say so: the form can also
// log them one by one. But only focus mode keeps the plan next to them.
func (w *Workout) FromFocusMode() bool {
	return slices.ContainsFunc(w.Entries, func(e Entry) bool { return len(e.Sets) > 0 && e.Plan != Target{} })
}

// Summarize is the one-line summary of sets logged one by one: the number of sets, the reps (when every
// set had the same), the heaviest weight, and the total time.
func Summarize(sets []Set) Target {
	var t Target
	withReps := 0
	sameReps := true
	var minutes Num
	for _, s := range sets {
		if s.Reps != nil {
			withReps++
		}
		if first := sets[0].Reps; (s.Reps == nil) != (first == nil) || (first != nil && *s.Reps != *first) {
			sameReps = false
		}
		if s.WeightKg != nil && (t.WeightKg == nil || t.WeightKg.Less(*s.WeightKg)) {
			t.WeightKg = s.WeightKg
		}
		minutes = minutes.Add(orZero(s.DurationMinutes))
	}
	if withReps > 0 {
		t.Sets = &withReps
	}
	if sameReps && len(sets) > 0 {
		t.Reps = sets[0].Reps
	}
	if minutes.Positive() {
		t.DurationMinutes = &minutes
	}
	return t
}

// BestSet is where the best set is: heaviest weight, then most reps, then longest time. -1 for no sets.
func BestSet(sets []Set) int {
	best := -1
	for i, s := range sets {
		if best < 0 || compareSets(s, sets[best]) > 0 {
			best = i
		}
	}
	return best
}

func compareSets(a, b Set) int {
	weight := func(s Set) Num {
		if s.WeightKg == nil {
			return N(-1)
		}
		return *s.WeightKg
	}
	reps := func(s Set) int {
		if s.Reps == nil {
			return 0
		}
		return *s.Reps
	}
	return cmp.Or(
		weight(a).Cmp(weight(b)),
		cmp.Compare(reps(a), reps(b)),
		orZero(a.DurationMinutes).Cmp(orZero(b.DurationMinutes)))
}

// SetHistory is a set from an earlier workout, for "Last time" and "Best".
type SetHistory struct {
	Date Date `json:"date"`
	Set  Set  `json:"set"`
}

// EarlierSets finds the best set of the latest workout with this exercise, and the best set ever.
func EarlierSets(name string, earlier []*Workout) (latest, best *SetHistory) {
	key := ExerciseKey(name)
	var newest *Workout
	var sets []Set
	var days []Date
	for _, w := range earlier {
		for i := range w.Entries {
			e := &w.Entries[i]
			if ExerciseKey(e.Name) != key {
				continue
			}
			done := e.AsSets()
			if newest == nil || oldestFirst(w, newest) > 0 {
				newest, latest = w, nil
				if b := BestSet(done); b >= 0 {
					latest = &SetHistory{w.Date, done[b]}
				}
			}
			for _, s := range done {
				sets, days = append(sets, s), append(days, w.Date)
			}
		}
	}
	if b := BestSet(sets); b >= 0 {
		best = &SetHistory{days[b], sets[b]}
	}
	return latest, best
}

const (
	statsWeeks        = 12
	statsMaxExercises = 20
)

// Stats are the dashboard numbers.
type Stats struct {
	TotalWorkouts        int                `json:"totalWorkouts"`
	WorkoutsLast7Days    int                `json:"workoutsLast7Days"`
	WorkoutsThisMonth    int                `json:"workoutsThisMonth"`
	ActiveDaysThisWeek   int                `json:"activeDaysThisWeek"`
	TotalSets            int                `json:"totalSets"`
	TotalReps            int                `json:"totalReps"`
	TotalVolumeKg        Num                `json:"totalVolumeKg"`
	TotalDistanceKm      Num                `json:"totalDistanceKm"`
	TotalDurationMinutes Num                `json:"totalDurationMinutes"`
	LastWorkout          *LastWorkout       `json:"lastWorkout"`
	ByType               []TypeCount        `json:"byType"`
	Weekly               []WeekCount        `json:"weekly"`
	Exercises            []ExerciseProgress `json:"exercises"`
}

type TypeCount struct {
	Type  RoutineType `json:"type"`
	Count int         `json:"count"`
}

// WeekCount is the number of workouts in the week starting on WeekStart (a Monday).
type WeekCount struct {
	WeekStart Date `json:"weekStart"`
	Count     int  `json:"count"`
}

type ExerciseProgress struct {
	Name                string `json:"name"`
	TimesLogged         int    `json:"timesLogged"`
	LastDate            Date   `json:"lastDate"`
	LastSets            *int   `json:"lastSets"`
	LastReps            *int   `json:"lastReps"`
	LastWeightKg        *Num   `json:"lastWeightKg"`
	BestWeightKg        *Num   `json:"bestWeightKg"`
	TotalVolumeKg       Num    `json:"totalVolumeKg"`
	LastDistanceKm      *Num   `json:"lastDistanceKm"`
	LastDurationMinutes *Num   `json:"lastDurationMinutes"`
}

// ComputeStats works out the dashboard from one user's finished workouts.
func ComputeStats(workouts []*Workout, today Date) Stats {
	week := today.StartOfWeek()
	stats := Stats{
		TotalWorkouts: len(workouts),
		WorkoutsLast7Days: count(workouts, func(w *Workout) bool {
			return w.Date > today-7 && w.Date <= today
		}),
		WorkoutsThisMonth: count(workouts, func(w *Workout) bool {
			return w.Date.StartOfMonth() == today.StartOfMonth()
		}),
		ActiveDaysThisWeek: len(uniqueDays(datesOf(filter(workouts, func(w *Workout) bool {
			return w.Date >= week && w.Date <= today
		})))),
		TotalVolumeKg:        sum(workouts, (*Workout).VolumeKg),
		TotalDistanceKm:      sum(workouts, (*Workout).DistanceKm),
		TotalDurationMinutes: sum(workouts, (*Workout).Minutes),
		Exercises:            exerciseProgress(workouts),
	}

	var newest *Workout
	perWeek := map[Date]int{}
	perType := map[RoutineType]int{}
	for _, w := range workouts {
		if newest == nil || oldestFirst(w, newest) > 0 {
			newest = w
		}
		perWeek[w.Date.StartOfWeek()]++
		perType[w.Type]++
		for i := range w.Entries {
			if sets := w.Entries[i].Actual.Sets; sets != nil {
				stats.TotalSets += *sets
			}
			stats.TotalReps += w.Entries[i].TotalReps()
		}
	}
	if newest != nil {
		stats.LastWorkout = &LastWorkout{newest.ID, newest.Date, newest.Name, newest.Type}
	}
	for _, t := range all[routineTypes]() {
		stats.ByType = append(stats.ByType, TypeCount{t, perType[t]})
	}
	for i := statsWeeks - 1; i >= 0; i-- {
		start := week - Date(7*i)
		stats.Weekly = append(stats.Weekly, WeekCount{start, perWeek[start]})
	}
	return stats
}

// done is one exercise in one workout.
type done struct {
	workout *Workout
	entry   *Entry
}

func allEntries(workouts []*Workout) []done {
	var list []done
	for _, w := range workouts {
		for i := range w.Entries {
			list = append(list, done{w, &w.Entries[i]})
		}
	}
	return list
}

// newestOf returns the latest one; the first of them when several are equally late.
func newestOf(list []done) done {
	return slices.MaxFunc(list, func(a, b done) int { return oldestFirst(a.workout, b.workout) })
}

// exerciseProgress is, per exercise, how it went last time and the best weight.
func exerciseProgress(workouts []*Workout) []ExerciseProgress {
	list := []ExerciseProgress{}
	for _, g := range groupBy(allEntries(workouts), func(d done) string { return ExerciseKey(d.entry.Name) }) {
		latest := newestOf(g.items)
		p := ExerciseProgress{
			Name:                strings.TrimSpace(latest.entry.Name),
			TimesLogged:         len(g.items),
			LastDate:            latest.workout.Date,
			LastSets:            latest.entry.Actual.Sets,
			LastReps:            latest.entry.Actual.Reps,
			LastWeightKg:        latest.entry.Actual.WeightKg,
			LastDistanceKm:      latest.entry.Actual.DistanceKm,
			LastDurationMinutes: latest.entry.Actual.DurationMinutes,
			TotalVolumeKg:       sum(g.items, func(d done) Num { return d.entry.VolumeKg() }),
		}
		for _, d := range g.items {
			if kg := d.entry.Actual.WeightKg; kg != nil && (p.BestWeightKg == nil || p.BestWeightKg.Less(*kg)) {
				p.BestWeightKg = kg
			}
		}
		list = append(list, p)
	}
	slices.SortStableFunc(list, func(a, b ExerciseProgress) int {
		return cmp.Or(cmp.Compare(b.LastDate, a.LastDate), compareNames(a.Name, b.Name))
	})
	return list[:min(len(list), statsMaxExercises)]
}

type LastWorkout struct {
	ID   uuid.UUID   `json:"id"`
	Date Date        `json:"date"`
	Name string      `json:"name"`
	Type RoutineType `json:"type"`
}
