package fit

import (
	"slices"
	"testing"

	"github.com/google/uuid"
)

// reached gives, for one achievement, the day it was reached and how far along it is.
func reached(t *testing.T, all []Achievement, metric AchievementMetric, target string) []any {
	t.Helper()
	a := find(t, all, func(a Achievement) bool { return a.Metric == metric && a.Target.Equal(Dec(target)) })
	return these(a.AchievedOn, a.Value)
}

func achieve(workouts ...*Workout) []Achievement {
	return ComputeAchievements(AchievementData{Workouts: workouts}, tuesday)
}

func TestNothingLoggedNothingReached(t *testing.T) {
	keys := map[string]bool{}
	for _, a := range achieve() {
		keys[a.Key] = true
		if a.AchievedOn != nil || !a.Value.IsZero() {
			t.Errorf("reached without doing anything: %+v", a)
		}
	}
	if len(keys) != len(catalog) || len(keys) < 40 || !keys["DistanceKm:42.2"] {
		t.Errorf("keys %v", keys)
	}
	for key, known := range map[string]bool{"DistanceKm:42.2": true, "Workouts:1": true, "Workouts:2": false, "Nonsense:5": false, "": false} {
		if IsAchievementKey(key) != known {
			t.Errorf("%q: should be known: %v", key, known)
		}
	}
}

func TestAchievementsRememberTheDay(t *testing.T) {
	var runs []*Workout
	for i := range 10 {
		runs = append(runs, workout(tuesday-20+Date(i), Running, timed("Run", "5", "30")))
	}
	all := achieve(runs...)
	for _, c := range []struct {
		metric       AchievementMetric
		target, want string
	}{
		{AchieveWorkouts, "1", `["2026-12-02",10]`},
		{AchieveWorkouts, "10", `["2026-12-11",10]`},
		{AchieveWorkouts, "25", `[null,10]`},
		{AchieveDistanceKm, "10", `["2026-12-03",50]`},
		{AchieveDistanceKm, "42.2", `["2026-12-10",50]`}, // 45 km after nine runs
		{AchieveStreakDays, "3", `["2026-12-04",10]`},
		{AchieveStreakDays, "7", `["2026-12-08",10]`},
		{AchieveStreakDays, "14", `[null,10]`},
		{AchieveMinutes, "600", `[null,300]`},
	} {
		same(t, c.metric.String()+" "+c.target, reached(t, all, c.metric, c.target), c.want)
	}
}

func TestActiveWeeks(t *testing.T) {
	// A workout every Wednesday for 4 weeks, then a week off, then one more.
	all := achieve(workout(tuesday-27, Gym), workout(tuesday-20, Gym), workout(tuesday-13, Gym), workout(tuesday-6, Gym), workout(tuesday+8, Gym))
	same(t, "4 weeks", reached(t, all, AchieveActiveWeeks, "4"), `["2026-12-16",4]`)
	same(t, "12 weeks", reached(t, all, AchieveActiveWeeks, "12"), `[null,4]`)
}

func TestVariety(t *testing.T) {
	all := achieve(
		workout(tuesday-4, Gym, lift("Bench press", 3, 8, "60"), lift("bench press ", 1, 8, "60")), // one exercise
		workout(tuesday-3, Yoga, timed("Flow", "", "20")),
		workout(tuesday-2, Running, timed("Run", "5", "30")),
		workout(tuesday-1, Other, timed("Swim", "", "30")))
	same(t, "types", reached(t, all, AchieveWorkoutTypes, "4"), `["2026-12-21",4]`)
	same(t, "exercises", reached(t, all, AchieveExercises, "10"), `[null,4]`)
}

func TestRecordsAndFocusWorkouts(t *testing.T) {
	better := workout(tuesday-1, Gym, lift("Squat", 3, 5, "85"))
	better.Entries[0].Sets = []Set{{Reps: ptr(5), WeightKg: number("85")}}
	better.Entries[0].Plan = Target{Sets: ptr(3)}
	form := workout(tuesday-3, Gym, lift("Squat", 3, 5, "80"))
	form.Entries[0].Sets = slices.Repeat([]Set{{Reps: ptr(5), WeightKg: number("80")}}, 3) // logged set by set in the form: no plan
	all := achieve(form, workout(tuesday-2, Gym, lift("Squat", 3, 5, "80")), better)
	same(t, "records", reached(t, all, AchieveRecords, "1")[0], `"2026-12-21"`)
	same(t, "focus", reached(t, all, AchieveFocusWorkouts, "10"), `[null,1]`)
}

func TestAProgramIsCompletedWhenEveryDayWasDone(t *testing.T) {
	program, day1, day2 := uuid.New(), uuid.New(), uuid.New()
	a, again, b := workout(tuesday-5, Gym), workout(tuesday-4, Gym), workout(tuesday-2, Gym)
	a.ProgramDayID, again.ProgramDayID, b.ProgramDayID = &day1, &day1, &day2 // the same day twice doesn't finish it
	all := ComputeAchievements(AchievementData{
		Workouts:     []*Workout{a, again, b},
		ProgramOfDay: map[uuid.UUID]uuid.UUID{day1: program, day2: program},
		ProgramDays:  map[uuid.UUID]int{program: 2},
	}, tuesday)
	same(t, "workouts", reached(t, all, AchieveProgramWorkouts, "1")[0], `"2026-12-17"`)
	same(t, "completed", reached(t, all, AchieveProgramsCompleted, "1")[0], `"2026-12-20"`)
}

func TestGoalWeeksCountOnTheDayTheyWereReached(t *testing.T) {
	// Twice a week since four weeks ago, reached every week on the second workout.
	start := tuesday - 29 // a Monday
	var all []*Workout
	for week := range 4 {
		all = append(all, workout(start+Date(7*week), Gym), workout(start+Date(7*week)+2, Gym))
	}
	got := ComputeAchievements(AchievementData{Workouts: all, Goals: []*Goal{{Metric: GoalWorkouts, Target: N(2), StartDate: start}}}, tuesday)
	same(t, "first", reached(t, got, AchieveGoalWeeks, "1"), `["2026-11-25",4]`)
	same(t, "streak", reached(t, got, AchieveGoalStreak, "4"), `["2026-12-16",4]`)
}

func TestMoodsWeekendsAndComebacks(t *testing.T) {
	var moods []Date
	for i := range 7 {
		moods = append(moods, tuesday-6+Date(i))
	}
	all := ComputeAchievements(AchievementData{MoodDays: moods, Workouts: []*Workout{
		workout(day(2026, 11, 20), Gym),
		workout(day(2026, 12, 19), Gym), // a Saturday after 29 days off: a comeback
		workout(day(2026, 12, 20), Gym), // and Sunday: a full weekend
	}}, tuesday)
	same(t, "mood streak", reached(t, all, AchieveMoodStreak, "7"), `["2026-12-22",7]`)
	same(t, "mood days", reached(t, all, AchieveMoodDays, "30"), `[null,7]`)
	same(t, "weekend", reached(t, all, AchieveWeekends, "1"), `["2026-12-20",1]`)
	same(t, "comeback", reached(t, all, AchieveComebacks, "1"), `["2026-12-19",1]`)
}
