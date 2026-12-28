package fit

import "testing"

var tuesday = day(2026, 12, 22)

func TestChallengeProgress(t *testing.T) {
	now := run(tuesday, "99")
	now.InProgress = true
	all := []*Workout{run(day(2026, 11, 30), "50"), // November: doesn't count
		run(day(2026, 12, 2), "8"), run(day(2026, 12, 2), "4"), run(day(2026, 12, 9), "10"), run(day(2026, 12, 20), "6"), now}
	progress := func(metric ChallengeMetric, target int) []any {
		value, done := (&Challenge{Month: day(2026, 12, 1), Metric: metric, Target: N(target)}).
			Progress(all, []Date{day(2026, 11, 30), day(2026, 12, 5), day(2026, 12, 6)})
		return these(value, done)
	}
	same(t, "distance", progress(ChallengeDistanceKm, 20), `[28,"2026-12-09"]`)
	same(t, "two workouts on the 2nd are one day", progress(ChallengeActiveDays, 4), `[3,null]`)
	same(t, "mood", progress(ChallengeMoodDays, 2), `[2,"2026-12-06"]`)
}

func TestSuggestionsForSomeoneNew(t *testing.T) {
	same(t, "suggestions", SuggestChallenges(nil, nil, tuesday), `[{"metric":"Workouts","target":8,"basis":"Starter"},`+
		`{"metric":"ActiveDays","target":10,"basis":"Starter"},{"metric":"DistanceKm","target":20,"basis":"Starter"},`+
		`{"metric":"Minutes","target":300,"basis":"Starter"},{"metric":"VolumeKg","target":10000,"basis":"Starter"},`+
		`{"metric":"MoodDays","target":20,"basis":"Starter"}]`)
}

func TestSuggestionsAimABitAboveYourPace(t *testing.T) {
	// 5 km in 30 minutes every day for the last 30 days, and not yet today: 30 in December's 31 days, +10%.
	var all []*Workout
	for i := range 30 {
		all = append(all, workout(tuesday-1-Date(i), Running, timed("Run", "5", "30")))
	}
	got := map[string]any{}
	list := SuggestChallenges(all, nil, tuesday)
	for _, s := range list {
		got[s.Metric.String()] = these(s.Target, s.Basis)
	}
	delete(got, "VolumeKg") // never lifted
	delete(got, "MoodDays")
	same(t, "yours", got, `{"ActiveDays":[31,"YourMonths"],"DistanceKm":[165,"YourMonths"],"Minutes":[990,"YourMonths"],"Workouts":[33,"YourMonths"]}`)
	same(t, "yours come first", these(list[3].Basis, list[4].Basis, list[5].Basis), `["YourMonths","Starter","Starter"]`)
}

func TestSuggestionsUseThreeMonthsAndNeedTwoWeeks(t *testing.T) {
	old := []*Workout{run(day(2026, 12, 1), "10")}
	for i := range 50 {
		old = append(old, run(day(2025, 6, 1)+Date(i), "10"))
	}
	workouts := func(s ChallengeSuggestion) bool { return s.Metric == ChallengeWorkouts }
	same(t, "last year doesn't count", find(t, SuggestChallenges(old, nil, tuesday), workouts), `{"metric":"Workouts","target":1,"basis":"YourMonths"}`)

	var newcomer []*Workout
	for i := range 5 {
		newcomer = append(newcomer, run(tuesday-Date(i), "5"))
	}
	for _, s := range SuggestChallenges(newcomer, nil, tuesday) {
		if s.Basis != Starter {
			t.Errorf("five days is too early to tell: %+v", s)
		}
	}
}

func TestDayCountsNeverGoAboveTheMonth(t *testing.T) {
	var moods []Date
	for i := range 34 {
		moods = append(moods, day(2026, 1, 1)+Date(i))
	}
	s := find(t, SuggestChallenges(nil, moods, day(2026, 2, 3)), func(s ChallengeSuggestion) bool { return s.Metric == ChallengeMoodDays })
	same(t, "February", these(s.Target, LimitsOf(ChallengeMoodDays, day(2026, 2, 1)).Max), `[28,28]`)
}

func TestAChallengeCanBeChangedUntilTheSeventh(t *testing.T) {
	for d, can := range map[int]bool{1: true, 7: true, 8: false, 31: false} {
		if CanChangeChallenge(day(2026, 12, d)) != can {
			t.Errorf("the %dth: should be %v", d, can)
		}
	}
}
