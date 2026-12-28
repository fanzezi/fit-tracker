package fit

import (
	"slices"

	"github.com/google/uuid"
)

// GoalImpact is how one workout moved a weekly goal: its week before and after it, and the streak now.
type GoalImpact struct {
	GoalID      uuid.UUID    `json:"goalId"`
	Metric      GoalMetric   `json:"metric"`
	Type        *RoutineType `json:"type"`
	Target      Num          `json:"target"`
	WeekStart   Date         `json:"weekStart"`
	Before      Num          `json:"before"`
	After       Num          `json:"after"`
	JustReached bool         `json:"justReached"` // this workout took the week over the target
	Streak      int          `json:"streak"`
}

// ChallengeImpact is how one workout moved the challenge of its month.
type ChallengeImpact struct {
	Month         Date            `json:"month"`
	Metric        ChallengeMetric `json:"metric"`
	Target        Num             `json:"target"`
	Before        Num             `json:"before"`
	After         Num             `json:"after"`
	JustCompleted bool            `json:"justCompleted"`
}

// Impact is what a finished workout did for your goals and challenge, for the "Good job!" screen. Only what
// it moved: a goal or challenge it adds nothing to is left out.
type Impact struct {
	Goals     []GoalImpact     `json:"goals"`
	Challenge *ChallengeImpact `json:"challenge"`
}

// ImpactOf measures each goal's week, and the challenge's month, with and without the workout.
// challenge may be nil. workouts may or may not include the workout itself.
func ImpactOf(workout *Workout, goals []*Goal, challenge *Challenge, workouts []*Workout, moodDays []Date, today Date) Impact {
	impact := Impact{Goals: []GoalImpact{}}
	if workout.InProgress {
		return impact
	}

	without := filter(workouts, func(w *Workout) bool { return !w.InProgress && w.ID != workout.ID })
	with := append(slices.Clone(without), workout)
	week := workout.Date.StartOfWeek()

	goals = slices.Clone(goals)
	slices.SortStableFunc(goals, func(a, b *Goal) int { return a.CreatedAt.Compare(b.CreatedAt) })
	for _, goal := range goals {
		// The goal must cover the workout: its type, and a day within the goal (from its first week on).
		if !goal.covers(workout) || week < goal.StartDate.StartOfWeek() {
			continue
		}
		inWeek := func(w *Workout) bool { return goal.covers(w) && w.Date.StartOfWeek() == week }
		before, after := goal.measure(filter(without, inWeek)), goal.measure(filter(with, inWeek))
		if !before.Less(after) {
			continue
		}
		impact.Goals = append(impact.Goals, GoalImpact{
			GoalID: goal.ID, Metric: goal.Metric, Type: goal.Type, Target: goal.Target, WeekStart: week,
			Before: before, After: after,
			JustReached: before.Less(goal.Target) && !after.Less(goal.Target),
			Streak:      goal.Status(with, today).Streak,
		})
	}

	if challenge != nil && challenge.Month == workout.Date.StartOfMonth() {
		before, _ := challenge.Progress(without, moodDays)
		after, _ := challenge.Progress(with, moodDays)
		if before.Less(after) {
			impact.Challenge = &ChallengeImpact{
				Month: challenge.Month, Metric: challenge.Metric, Target: challenge.Target,
				Before: before, After: after,
				JustCompleted: before.Less(challenge.Target) && !after.Less(challenge.Target),
			}
		}
	}
	return impact
}
