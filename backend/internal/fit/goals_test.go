package fit

import "testing"

// Mondays: 30 November, 7, 14 and 21 December 2026.
var monday = day(2026, 12, 21)

func twoDays(start Date, end *Date) *Goal {
	return &Goal{ID: NewID(), Metric: GoalDays, Target: N(2), StartDate: start, EndDate: end}
}

// twoDaysIn is a workout on the Monday and the Sunday of each week.
func twoDaysIn(mondays ...Date) (list []*Workout) {
	for _, m := range mondays {
		list = append(list, workout(m, Gym), workout(m+6, Gym))
	}
	return list
}

func counts(s GoalStatus) []any { return these(s.Streak, s.BestStreak, s.WeeksReached, s.WeeksCounted) }

func TestDaysCountOnceButWorkoutsEach(t *testing.T) {
	twice := []*Workout{workout(monday, Gym), workout(monday, Gym)}
	same(t, "days", twoDays(monday, nil).Status(twice, monday).Current, `{"weekStart":"2026-12-21","value":1,"reached":false}`)
	goal := &Goal{Metric: GoalWorkouts, Target: N(2), StartDate: monday}
	same(t, "workouts", goal.Status(twice, monday).Current, `{"weekStart":"2026-12-21","value":2,"reached":true}`)
}

func TestAGoalOnlyCountsItsType(t *testing.T) {
	all := []*Workout{workout(monday, Running, timed("Run", "5.5", "30")), workout(monday, Other, timed("Bike", "20", "60"))}
	km := &Goal{Metric: GoalDistanceKm, Type: ptr(Running), Target: N(15), StartDate: monday}
	minutes := &Goal{Metric: GoalMinutes, Target: N(90), StartDate: monday}
	same(t, "values", these(km.Status(all, monday).Current.Value, minutes.Status(all, monday).Current.Reached), `[5.5,true]`)
}

func TestTheRunningWeekAddsToAStreakButDoesNotBreakIt(t *testing.T) {
	goal, before := twoDays(monday-14, nil), twoDaysIn(monday-14, monday-7)
	same(t, "open", counts(goal.Status(before, monday+2)), `[2,2,2,2]`)
	same(t, "reached", counts(goal.Status(append(before, twoDaysIn(monday)...), monday+6)), `[3,3,3,3]`)
}

func TestAMissedWeekBreaksTheStreak(t *testing.T) {
	s := twoDays(monday-28, nil).Status(twoDaysIn(monday-28, monday-21, monday-7), monday)
	same(t, "status", counts(s), `[1,2,3,4]`)
	same(t, "recent", pick(s.Recent, func(w GoalWeek) bool { return w.Reached }), `[true,true,false,true,false]`)
}

func TestAPartialFirstWeekCountsOnlyWhenReached(t *testing.T) {
	goal := twoDays(monday-3, nil) // made on a Friday
	same(t, "missed", counts(goal.Status(nil, monday)), `[0,0,0,0]`)
	same(t, "days since Monday count", counts(goal.Status(twoDaysIn(monday-7), monday)), `[1,1,1,1]`)
}

func TestAnEndedGoal(t *testing.T) {
	goal := twoDays(monday-14, ptr(monday-1))
	if !goal.HasEnded(monday) || goal.HasEnded(monday-1) {
		t.Error("the last day still counts")
	}
	s := goal.Status(twoDaysIn(monday-14, monday), monday+6)
	same(t, "status", these(s.Current, s.WeeksReached, s.WeeksCounted), `[null,1,2]`)
}

// ---- What a workout did for your goals and challenge ----

var (
	weekStart = day(2026, 12, 14)
	wednesday = weekStart + 2
	friday    = weekStart + 4
)

func weekly(metric GoalMetric, target int) *Goal {
	return &Goal{ID: NewID(), Metric: metric, Target: N(target), StartDate: weekStart - 14}
}

func run(date Date, km string) *Workout { return workout(date, Running, timed("Run", km, "")) }

func moved(impact Impact) []any {
	return pick(impact.Goals, func(g GoalImpact) any {
		return these(g.Metric, g.WeekStart, g.Before, g.After, g.JustReached, g.Streak)
	})
}

func TestImpactShowsTheWeekBeforeAndAfter(t *testing.T) {
	w := run(wednesday, "5")
	same(t, "impact", moved(ImpactOf(w, []*Goal{weekly(GoalDays, 2)}, nil, []*Workout{run(weekStart, "5"), w}, nil, friday)),
		`[["Days","2026-12-14",1,2,true,1]]`)
}

func TestImpactLeavesOutWhatTheWorkoutAddsNothingTo(t *testing.T) {
	w := run(wednesday, "") // the same day as the other, and no distance
	goals := []*Goal{weekly(GoalDays, 3), weekly(GoalDistanceKm, 20), weekly(GoalWorkouts, 3)}
	same(t, "impact", moved(ImpactOf(w, goals, nil, []*Workout{run(wednesday, "5"), w}, nil, friday)),
		`[["Workouts","2026-12-14",1,2,false,0]]`)
}

func TestImpactCountsOnlyGoalsOfTheTypeAndDates(t *testing.T) {
	w := workout(wednesday, Gym)
	runs, any, ended, nextWeek, sinceFriday := weekly(GoalWorkouts, 2), weekly(GoalWorkouts, 2), weekly(GoalWorkouts, 2), weekly(GoalWorkouts, 2), weekly(GoalWorkouts, 2)
	runs.Type, ended.EndDate, nextWeek.StartDate, sinceFriday.StartDate = ptr(Running), ptr(weekStart+1), weekStart+7, friday
	impact := ImpactOf(w, []*Goal{runs, any, ended, nextWeek, sinceFriday}, nil, []*Workout{w}, nil, friday)
	if len(impact.Goals) != 2 || impact.Goals[0].GoalID != any.ID || impact.Goals[1].GoalID != sinceFriday.ID {
		t.Errorf("got %+v", impact.Goals)
	}
}

func TestImpactOnTheChallengeOfTheMonth(t *testing.T) {
	challenge := &Challenge{Month: day(2026, 12, 1), Metric: ChallengeDistanceKm, Target: N(20)}
	impactOf := func(w *Workout) *ChallengeImpact {
		return ImpactOf(w, nil, challenge, []*Workout{run(weekStart, "15"), w}, nil, friday).Challenge
	}
	same(t, "completed", impactOf(run(wednesday, "8")),
		`{"month":"2026-12-01","metric":"DistanceKm","target":20,"before":15,"after":23,"justCompleted":true}`)
	if impactOf(run(day(2026, 11, 30), "8")) != nil || impactOf(workout(wednesday, Gym)) != nil {
		t.Error("another month, or nothing added: no challenge to show")
	}
}

func TestAWorkoutInProgressHasDoneNothingYet(t *testing.T) {
	w := run(wednesday, "5")
	w.InProgress = true
	same(t, "impact", ImpactOf(w, []*Goal{weekly(GoalWorkouts, 1)}, nil, []*Workout{w}, nil, friday), `{"goals":[],"challenge":null}`)
}
