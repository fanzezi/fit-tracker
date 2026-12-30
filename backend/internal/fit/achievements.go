package fit

import (
	"cmp"
	"maps"
	"slices"
	"time"

	"github.com/google/uuid"
)

// Achievements are worked out from the history (only which ones were seen is stored). Each metric is
// replayed in date order, so every achievement knows the day it was reached.

const comebackDays = 14

// Achievement is one achievement: reach Target of a metric.
type Achievement struct {
	Key        string            `json:"key"`
	Metric     AchievementMetric `json:"metric"`
	Target     Num               `json:"target"`
	Value      Num               `json:"value"`      // how far along you are
	AchievedOn *Date             `json:"achievedOn"` // the day it was reached (nil: not yet)
}

// AchievementData is everything achievements look at, for one user.
type AchievementData struct {
	Workouts []*Workout
	MoodDays []Date
	Goals    []*Goal
	// Program day → its program, and how many days each program has (for "completed a program").
	ProgramOfDay map[uuid.UUID]uuid.UUID
	ProgramDays  map[uuid.UUID]int
}

type achievementTarget struct {
	metric AchievementMetric
	target Num
}

func (a achievementTarget) key() string { return a.metric.String() + ":" + a.target.String() }

// catalog is all achievements, in the order the app shows them.
var catalog = func() []achievementTarget {
	var list []achievementTarget
	add := func(metric AchievementMetric, targets ...Num) {
		for _, t := range targets {
			list = append(list, achievementTarget{metric, t})
		}
	}
	add(AchieveWorkouts, N(1), N(10), N(25), N(50), N(100), N(250), N(500))
	add(AchieveStreakDays, N(3), N(7), N(14), N(30))
	add(AchieveActiveWeeks, N(4), N(12), N(26))
	add(AchieveDistanceKm, N(10), Dec("42.2"), N(100), N(500), N(1000))
	add(AchieveVolumeKg, N(1_000), N(10_000), N(100_000), N(1_000_000))
	add(AchieveMinutes, N(600), N(3_000), N(6_000))
	add(AchieveWorkoutTypes, N(4))
	add(AchieveExercises, N(10), N(25))
	add(AchieveRecords, N(1), N(10), N(50))
	add(AchieveGoalWeeks, N(1), N(10))
	add(AchieveGoalStreak, N(4))
	add(AchieveProgramWorkouts, N(1), N(10))
	add(AchieveProgramsCompleted, N(1))
	add(AchieveFocusWorkouts, N(1), N(10))
	add(AchieveMoodDays, N(1), N(30), N(100))
	add(AchieveMoodStreak, N(7), N(30))
	add(AchieveWeekends, N(1))
	add(AchieveComebacks, N(1))
	return list
}()

// IsAchievementKey tells whether a key like "Workouts:10" is in the catalog.
func IsAchievementKey(key string) bool {
	return slices.ContainsFunc(catalog, func(a achievementTarget) bool { return a.key() == key })
}

// timeline is a metric over time: the value so far on each day it grew.
type timeline []point

type point struct {
	day   Date
	value Num
}

// ComputeAchievements works out every achievement in the catalog.
func ComputeAchievements(data AchievementData, today Date) []Achievement {
	workouts := finishedInOrder(data.Workouts)
	days := datesOf(workouts)
	flag := func(yes func(*Workout) bool) func(*Workout) Num {
		return func(w *Workout) Num {
			if yes(w) {
				return N(1)
			}
			return Num{}
		}
	}
	goalWeeks, goalStreak := goalTimelines(data.Goals, workouts, today)
	timelines := map[AchievementMetric]timeline{
		AchieveWorkouts:          runningTotal(workouts, func(*Workout) Num { return N(1) }),
		AchieveDistanceKm:        runningTotal(workouts, (*Workout).DistanceKm),
		AchieveVolumeKg:          runningTotal(workouts, (*Workout).VolumeKg),
		AchieveMinutes:           runningTotal(workouts, (*Workout).Minutes),
		AchieveFocusWorkouts:     runningTotal(workouts, flag((*Workout).FromFocusMode)),
		AchieveProgramWorkouts:   runningTotal(workouts, flag(func(w *Workout) bool { return w.ProgramDayID != nil })),
		AchieveStreakDays:        bestRun(days, 1, func(d Date) Date { return d }),
		AchieveActiveWeeks:       bestRun(days, 7, Date.StartOfWeek),
		AchieveWorkoutTypes:      typesTried(workouts),
		AchieveExercises:         exercisesTried(workouts),
		AchieveRecords:           recordsBeaten(workouts),
		AchieveProgramsCompleted: programsCompleted(workouts, data),
		AchieveMoodDays:          countUp(uniqueDays(data.MoodDays)),
		AchieveMoodStreak:        bestRun(data.MoodDays, 1, func(d Date) Date { return d }),
		AchieveWeekends:          fullWeekends(days),
		AchieveComebacks:         comebacks(days),
		AchieveGoalWeeks:         goalWeeks,
		AchieveGoalStreak:        goalStreak,
	}

	list := make([]Achievement, len(catalog))
	for i, a := range catalog {
		list[i] = Achievement{Key: a.key(), Metric: a.metric, Target: a.target}
		for _, p := range timelines[a.metric] {
			list[i].Value = p.value
			if list[i].AchievedOn == nil && !p.value.Less(a.target) {
				list[i].AchievedOn = &p.day
			}
		}
	}
	return list
}

func runningTotal(workouts []*Workout, amount func(*Workout) Num) timeline {
	var total Num
	var t timeline
	for _, w := range workouts {
		if add := amount(w); add.Positive() {
			total = total.Add(add)
			t = append(t, point{w.Date, total})
		}
	}
	return t
}

// countUp numbers the days 1, 2, 3…
func countUp(days []Date) timeline {
	var t timeline
	for i, d := range days {
		t = append(t, point{d, N(i + 1)})
	}
	return t
}

// bestRun is the longest run so far of days (step 1) or weeks (step 7) in a row, noted each time it grows.
func bestRun(days []Date, step Date, period func(Date) Date) timeline {
	var t timeline
	var previous Date
	run := 0
	for _, day := range uniqueDays(days) {
		switch p := period(day); {
		case run > 0 && p == previous:
			continue // same week
		case run > 0 && p == previous+step:
			run++
			previous = p
		default:
			run = 1
			previous = p
		}
		if run > len(t) { // every point is one longer than the one before
			t = append(t, point{day, N(run)})
		}
	}
	return t
}

func typesTried(workouts []*Workout) timeline {
	var first []Date
	for _, g := range groupBy(workouts, func(w *Workout) RoutineType { return w.Type }) {
		first = append(first, g.items[0].Date)
	}
	return countUp(first)
}

func exercisesTried(workouts []*Workout) timeline {
	var first []Date
	for _, g := range groupBy(allEntries(workouts), func(d done) string { return ExerciseKey(d.entry.Name) }) {
		if g.key != "" {
			first = append(first, g.items[0].workout.Date)
		}
	}
	return countUp(first)
}

// recordsBeaten counts personal records. A first value isn't one.
func recordsBeaten(workouts []*Workout) timeline {
	var beaten []Date
	for _, i := range improvements(workouts) {
		if i.previous != nil {
			beaten = append(beaten, i.workout.Date)
		}
	}
	return countUp(beaten)
}

// programsCompleted: a program is completed once every one of its days was done (in any run through it).
func programsCompleted(workouts []*Workout, data AchievementData) timeline {
	doneDays := map[uuid.UUID]map[uuid.UUID]bool{}
	var completed []Date
	for _, w := range workouts {
		if w.ProgramDayID == nil {
			continue
		}
		program, ok := data.ProgramOfDay[*w.ProgramDayID]
		if !ok || doneDays[program][*w.ProgramDayID] {
			continue
		}
		if doneDays[program] == nil {
			doneDays[program] = map[uuid.UUID]bool{}
		}
		doneDays[program][*w.ProgramDayID] = true
		if len(doneDays[program]) == data.ProgramDays[program] {
			completed = append(completed, w.Date)
		}
	}
	return countUp(completed)
}

// fullWeekends are weekends with a workout on both Saturday and Sunday, counted on the Sunday.
func fullWeekends(days []Date) timeline {
	days = uniqueDays(days)
	return countUp(filter(days, func(d Date) bool {
		_, saturday := slices.BinarySearch(days, d-1)
		return d.Weekday() == time.Sunday && saturday
	}))
}

// comebacks are workouts after a break of at least comebackDays days.
func comebacks(days []Date) timeline {
	days = uniqueDays(days)
	var back []Date
	for i := 1; i < len(days); i++ {
		if days[i]-days[i-1] >= comebackDays {
			back = append(back, days[i])
		}
	}
	return countUp(back)
}

// goalTimelines gives the weeks any goal was reached (on the day it was reached), and the best run of weeks
// in a row for one goal. The running week only counts once reached.
func goalTimelines(goals []*Goal, workouts []*Workout, today Date) (weeks, streak timeline) {
	var reached []Date
	var runs timeline
	for _, goal := range goals {
		lastDay := today
		if goal.HasEnded(today) {
			lastDay = *goal.EndDate
		}
		byWeek := map[Date][]*Workout{}
		for _, w := range workouts {
			if goal.covers(w) && w.Date <= lastDay {
				byWeek[w.Date.StartOfWeek()] = append(byWeek[w.Date.StartOfWeek()], w)
			}
		}
		run := 0
		var previous Date
		for _, week := range slices.Sorted(maps.Keys(byWeek)) {
			if week < goal.StartDate.StartOfWeek() {
				continue
			}
			on, ok := reachedOn(goal, byWeek[week])
			if !ok {
				continue // the gap to the next reached week ends the run
			}
			if run > 0 && week == previous+7 {
				run++
			} else {
				run = 1
			}
			previous = week
			reached = append(reached, on)
			runs = append(runs, point{on, N(run)})
		}
	}

	// Several goals: the timeline is the best run reached by each day.
	slices.SortStableFunc(runs, func(a, b point) int { return cmp.Compare(a.day, b.day) })
	var best Num
	for _, p := range runs {
		if best.Less(p.value) {
			best = p.value
			streak = append(streak, p)
		}
	}
	slices.Sort(reached)
	return countUp(reached), streak
}

// reachedOn is the day in the week the goal's target was reached, if it was.
func reachedOn(goal *Goal, week []*Workout) (Date, bool) {
	for _, day := range uniqueDays(datesOf(week)) {
		sofar := filter(week, func(w *Workout) bool { return w.Date <= day })
		if !goal.measure(sofar).Less(goal.Target) {
			return day, true
		}
	}
	return 0, false
}
