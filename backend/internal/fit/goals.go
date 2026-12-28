package fit

const recentGoalWeeks = 8

// GoalWeek is one week (from Monday) of a goal.
type GoalWeek struct {
	WeekStart Date `json:"weekStart"`
	Value     Num  `json:"value"`
	Reached   bool `json:"reached"`
}

// GoalStatus is how a goal is going.
type GoalStatus struct {
	Current      *GoalWeek  `json:"current"` // this week, or nil once the goal has ended
	Streak       int        `json:"streak"`  // weeks reached in a row; the running week adds to it, but can't break it
	BestStreak   int        `json:"bestStreak"`
	WeeksReached int        `json:"weeksReached"`
	WeeksCounted int        `json:"weeksCounted"` // all full weeks, plus the running or a partial week if reached
	Recent       []GoalWeek `json:"recent"`       // the last weeks, oldest first, for the row of squares
}

func (g *Goal) HasEnded(today Date) bool { return g.EndDate != nil && *g.EndDate < today }

func (g *Goal) covers(w *Workout) bool {
	return (g.Type == nil || *g.Type == w.Type) && (g.EndDate == nil || w.Date <= *g.EndDate)
}

// Status works out how the goal is going. Weeks run Monday to Sunday. A week the goal only covers partly
// (made on a Friday, or ending on a Tuesday) counts when it was reached and is left out when it wasn't.
func (g *Goal) Status(workouts []*Workout, today Date) GoalStatus {
	ended := g.HasEnded(today)
	lastDay := today
	if ended {
		lastDay = *g.EndDate
	}
	lastWeek := lastDay.StartOfWeek()

	// Workouts from earlier in the starting week count too: "this week" means since Monday.
	byWeek := map[Date][]*Workout{}
	for _, w := range workouts {
		if g.covers(w) {
			byWeek[w.Date.StartOfWeek()] = append(byWeek[w.Date.StartOfWeek()], w)
		}
	}

	weeks := []GoalWeek{}
	for week := g.StartDate.StartOfWeek(); week <= lastWeek; week += 7 {
		value := g.measure(byWeek[week])
		reached := !value.Less(g.Target)
		running := !ended && week == lastWeek
		partial := g.StartDate > week || (g.EndDate != nil && *g.EndDate < week+6)
		if reached || running || !partial {
			weeks = append(weeks, GoalWeek{week, value, reached})
		}
	}

	status := GoalStatus{Recent: last(weeks, recentGoalWeeks)}
	counted := weeks
	if !ended && len(weeks) > 0 {
		status.Current = &weeks[len(weeks)-1]
		if !status.Current.Reached {
			counted = weeks[:len(weeks)-1]
		}
	}
	status.WeeksCounted = len(counted)
	for _, week := range counted {
		if week.Reached {
			status.WeeksReached++
			status.Streak++
		} else {
			status.Streak = 0
		}
		status.BestStreak = max(status.BestStreak, status.Streak)
	}
	return status
}

// measure is how far these workouts get towards the goal (days, workouts, km or minutes).
func (g *Goal) measure(workouts []*Workout) Num {
	switch g.Metric {
	case GoalDays:
		return N(len(uniqueDays(datesOf(workouts))))
	case GoalWorkouts:
		return N(len(workouts))
	case GoalDistanceKm:
		return sum(workouts, (*Workout).DistanceKm)
	default:
		return sum(workouts, (*Workout).Minutes)
	}
}
