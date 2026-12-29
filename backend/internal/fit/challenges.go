package fit

import (
	"cmp"
	"slices"
)

const (
	// LastChangeDay: a challenge can be changed or removed up to and including this day of its month.
	LastChangeDay = 7
	// monthsLookedAt: suggestions look at this many full months before the current one, plus the current one so far.
	monthsLookedAt = 3
	// minDaysOfHistory: with less history than this, the pace says too little: starter targets instead.
	minDaysOfHistory = 14
)

// stretch: suggestions aim this much above your pace.
var stretch = Dec("1.1")

type ChallengeSuggestion struct {
	Metric ChallengeMetric `json:"metric"`
	Target Num             `json:"target"`
	Basis  SuggestionBasis `json:"basis"`
}

func CanChangeChallenge(today Date) bool { return today.Day() <= LastChangeDay }

// ChallengeLimit is what a target may be.
type ChallengeLimit struct {
	Min, Max Num
	Whole    bool
	Unit     string
}

// LimitsOf gives the limits per metric. Counts of days can't be more than the month has.
func LimitsOf(metric ChallengeMetric, month Date) ChallengeLimit {
	switch metric {
	case ChallengeWorkouts:
		return ChallengeLimit{N(1), N(100), true, "workouts"}
	case ChallengeActiveDays, ChallengeMoodDays:
		return ChallengeLimit{N(1), N(month.DaysInMonth()), true, "days"}
	case ChallengeDistanceKm:
		return ChallengeLimit{N(1), N(2_000), false, "km"}
	case ChallengeMinutes:
		return ChallengeLimit{N(10), N(10_000), true, "minutes"}
	default:
		return ChallengeLimit{N(100), N(10_000_000), true, "kg"}
	}
}

// starterTarget is a target nobody can miss on day one: what someone new is offered.
func starterTarget(metric ChallengeMetric) Num {
	switch metric {
	case ChallengeWorkouts:
		return N(8)
	case ChallengeActiveDays:
		return N(10)
	case ChallengeMinutes:
		return N(300)
	case ChallengeVolumeKg:
		return N(10_000)
	default: // km and mood days
		return N(20)
	}
}

func measureChallenge(metric ChallengeMetric, workouts []*Workout, moodDays []Date) Num {
	switch metric {
	case ChallengeWorkouts:
		return N(len(workouts))
	case ChallengeActiveDays:
		return N(len(uniqueDays(datesOf(workouts))))
	case ChallengeDistanceKm:
		return sum(workouts, (*Workout).DistanceKm)
	case ChallengeMinutes:
		return sum(workouts, (*Workout).Minutes)
	case ChallengeVolumeKg:
		return sum(workouts, (*Workout).VolumeKg)
	default:
		return N(len(uniqueDays(moodDays)))
	}
}

// Progress is how far along the challenge is, and the day the target was reached (nil: not yet).
func (c *Challenge) Progress(workouts []*Workout, moodDays []Date) (value Num, completedOn *Date) {
	end := c.Month + Date(c.Month.DaysInMonth())
	inMonth := func(d Date) bool { return d >= c.Month && d < end }
	workouts = filter(workouts, func(w *Workout) bool { return !w.InProgress && inMonth(w.Date) })
	moodDays = filter(moodDays, inMonth)

	for _, day := range uniqueDays(slices.Concat(datesOf(workouts), moodDays)) {
		sofar := measureChallenge(c.Metric,
			filter(workouts, func(w *Workout) bool { return w.Date <= day }),
			filter(moodDays, func(d Date) bool { return d <= day }))
		if !sofar.Less(c.Target) {
			completedOn = &day
			break
		}
	}
	return measureChallenge(c.Metric, workouts, moodDays), completedOn
}

// SuggestChallenges gives one suggestion per metric for this month: your pace lately (the last full months
// and this one so far, from the day you started logging that) as a month, plus a bit. With too little
// history, a starter target. Yours come first.
func SuggestChallenges(workouts []*Workout, moodDays []Date, today Date) []ChallengeSuggestion {
	month := today.StartOfMonth()
	windowStart := NewDate(month.Year(), month.Month()-monthsLookedAt, 1)
	workouts = filter(workouts, func(w *Workout) bool { return !w.InProgress && w.Date <= today })
	moodDays = filter(moodDays, func(d Date) bool { return d <= today })

	suggestions := []ChallengeSuggestion{}
	for _, metric := range all[challengeMetrics]() {
		limits := LimitsOf(metric, month)
		logged := datesOf(workouts)
		if metric == ChallengeMoodDays {
			logged = moodDays
		}
		from, total := windowStart, Num{}
		if len(logged) > 0 {
			from = max(slices.Min(logged), windowStart)
			total = measureChallenge(metric,
				filter(workouts, func(w *Workout) bool { return w.Date >= from }),
				filter(moodDays, func(d Date) bool { return d >= from }))
		}
		days := int(today-from) + 1
		if days < minDaysOfHistory || !total.Positive() {
			suggestions = append(suggestions, ChallengeSuggestion{metric, minOf(starterTarget(metric), limits.Max), Starter})
			continue
		}

		// Multiply before dividing, so a steady pace gives round numbers.
		perMonth := total.Mul(N(month.DaysInMonth())).Div(N(days))
		target := maxOf(limits.Min, minOf(limits.Max, niceTarget(metric, perMonth.Mul(stretch))))
		suggestions = append(suggestions, ChallengeSuggestion{metric, target, YourMonths})
	}
	slices.SortStableFunc(suggestions, func(a, b ChallengeSuggestion) int { return cmp.Compare(a.Basis, b.Basis) })
	return suggestions
}

// niceTarget rounds up to a number that reads well: whole counts, 5 km, half hours, 500 or 1,000 kg.
func niceTarget(metric ChallengeMetric, value Num) Num {
	step := 1
	switch metric {
	case ChallengeDistanceKm:
		if !value.Less(N(20)) {
			step = 5
		}
	case ChallengeMinutes:
		step = 30
	case ChallengeVolumeKg:
		step = 1_000
		if value.Less(N(5_000)) {
			step = 500
		}
	}
	return value.Div(N(step)).Ceil().Mul(N(step))
}
