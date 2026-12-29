package fit

import (
	"testing"
	"time"
)

var thursday = day(2026, 12, 17)

func TestStatsOfNothing(t *testing.T) {
	s := ComputeStats(nil, thursday)
	same(t, "stats", these(s.TotalWorkouts, s.LastWorkout, s.Exercises, len(s.Weekly)), `[0,null,[],12]`)
	same(t, "every type is listed", s.ByType,
		`[{"type":"Gym","count":0},{"type":"Yoga","count":0},{"type":"Running","count":0},{"type":"Other","count":0}]`)
	for _, week := range s.Weekly {
		if week.Count != 0 || week.WeekStart.Weekday() != time.Monday {
			t.Errorf("week %+v", week)
		}
	}
}

func TestStatsAddUp(t *testing.T) {
	s := ComputeStats([]*Workout{
		workout(thursday, Gym, lift("Bench press", 4, 8, "60"), lift("Push-ups", 3, 15, "")),
		workout(thursday-1, Running, timed("Easy run", "5.5", "32")),
		workout(thursday-2, Yoga, timed("Flow", "", "20")),
	}, thursday)
	same(t, "totals", these(s.TotalWorkouts, s.TotalSets, s.TotalReps, s.TotalVolumeKg, s.TotalDistanceKm, s.TotalDurationMinutes),
		`[3,7,77,1920,5.5,52]`)
}

func TestStatsPeriods(t *testing.T) {
	s := ComputeStats([]*Workout{
		workout(thursday, Gym),
		workout(thursday-3, Gym), workout(thursday-3, Running), // Monday, twice: one active day
		workout(thursday-4, Gym),        // last week's Sunday
		workout(thursday-6, Gym),        // still inside the 7 days
		workout(thursday-7, Gym),        // just outside
		workout(day(2026, 11, 30), Gym), // last month
		workout(day(2026, 1, 1), Gym),   // too old for the weeks
	}, thursday)
	same(t, "7 days, month, active days", these(s.WorkoutsLast7Days, s.WorkoutsThisMonth, s.ActiveDaysThisWeek), `[5,6,2]`)
	same(t, "weeks", these(s.Weekly[0], s.Weekly[10], s.Weekly[11]),
		`[{"weekStart":"2026-09-28","count":0},{"weekStart":"2026-12-07","count":3},{"weekStart":"2026-12-14","count":3}]`)
}

func TestLastWorkoutIsTheLatestDayThenTheLatestLogged(t *testing.T) {
	morning, evening := workout(thursday-1, Gym), workout(thursday-1, Running)
	evening.CreatedAt = morning.CreatedAt.Add(10 * time.Hour)
	s := ComputeStats([]*Workout{workout(thursday-3, Yoga), evening, morning}, thursday)
	if s.LastWorkout == nil || s.LastWorkout.ID != evening.ID || s.LastWorkout.Type != Running {
		t.Errorf("got %+v", s.LastWorkout)
	}
}

func TestExerciseProgress(t *testing.T) {
	s := ComputeStats([]*Workout{
		workout(thursday-14, Gym, lift("Bench press", 3, 5, "70")),   // heaviest
		workout(thursday-7, Gym, lift("bench press ", 4, 8, "60.0")), // written differently
		workout(thursday, Gym, lift("Bench press", 4, 8, "62.5"), lift("Squat", 5, 5, "100")),
	}, thursday)
	if len(s.Exercises) != 2 {
		t.Fatalf("got %+v", s.Exercises)
	}
	bench := s.Exercises[0]
	same(t, "bench", these(bench.Name, bench.TimesLogged, bench.LastDate, bench.LastWeightKg, bench.BestWeightKg, bench.TotalVolumeKg),
		`["Bench press",3,"2026-12-17",62.5,70,4970]`)
}

func TestLifetimeOfNothing(t *testing.T) {
	same(t, "lifetime", ComputeLifetime(nil, thursday), `{"totalWorkouts":0,"activeDays":0,"firstWorkout":null,"totalMinutes":0,`+
		`"totalDistanceKm":0,"totalVolumeKg":0,"totalSets":0,"longestStreakDays":0,"currentStreakDays":0,"favouriteType":null,"favouriteExercise":null}`)
}

func TestLifetime(t *testing.T) {
	today := day(2026, 12, 22)
	same(t, "lifetime", ComputeLifetime([]*Workout{
		workout(today-10, Gym, lift("bench press", 3, 10, "50")),
		workout(today-3, Running, timed("Run", "5", "30")),
		workout(today-2, Gym, lift("Bench press", 4, 8, "60"), lift("Row", 3, 10, "40")),
		workout(today-1, Gym, lift("Squat", 5, 5, "80")),
		workout(today-1, Yoga, timed("Flow", "", "20")),
	}, today), `{"totalWorkouts":5,"activeDays":4,"firstWorkout":"2026-12-12","totalMinutes":50,"totalDistanceKm":5,`+
		`"totalVolumeKg":6620,"totalSets":15,"longestStreakDays":3,"currentStreakDays":3,"favouriteType":"Gym",`+
		`"favouriteExercise":{"name":"Bench press","timesLogged":2}}`)
}

func TestAMissedDayEndsTheCurrentStreak(t *testing.T) {
	s := ComputeLifetime([]*Workout{workout(thursday-2, Gym)}, thursday)
	same(t, "streaks", these(s.CurrentStreakDays, s.LongestStreakDays), `[0,1]`)
}

func TestLastTimeAndBestSet(t *testing.T) {
	bySet := workout(thursday-5, Gym, Entry{Name: "squat", Sets: []Set{
		{Reps: ptr(5), WeightKg: number("90")}, {Reps: ptr(6), WeightKg: number("90")}, {Reps: ptr(12), WeightKg: number("50")},
	}})
	latest, best := EarlierSets("Squat ", []*Workout{
		workout(thursday-1, Gym, lift("Squat", 3, 10, "70"), lift("Curl", 1, 1, "200")), bySet, workout(thursday-9, Gym, lift("Squat", 1, 6, "90")),
	})
	same(t, "last", latest, `{"date":"2026-12-16","set":{"reps":10,"weightKg":70,"durationMinutes":null}}`)
	same(t, "best", best, `{"date":"2026-12-12","set":{"reps":6,"weightKg":90,"durationMinutes":null}}`)
	if latest, best = EarlierSets("Row", []*Workout{bySet}); latest != nil || best != nil {
		t.Error("never done before: nothing to show")
	}
}
