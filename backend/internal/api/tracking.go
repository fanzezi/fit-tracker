package api

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"

	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

type deleteFunc func(ctx context.Context, user, id uuid.UUID) error

// ---- Daily mood, by calendar day: /api/mood/2026-12-17 ----

// The browser sends its own local date, so "today" matches what the user sees.

// listMoods lists ?from= up to and including ?to=, newest first. Without them: the last 30 days.
func (a *API) listMoods(c *call) error {
	from, to, err := c.dateRange()
	if err != nil {
		return err
	}
	if from > to {
		return invalidField("from", "'from' must be on or before 'to'.")
	}
	if int(to-from)+1 > maxRangeDays {
		return invalidField("from", fmt.Sprintf("A range can be at most %d days.", maxRangeDays))
	}
	moods, err := a.store.Moods(c.Context(), c.user, from, to)
	if err != nil {
		return err
	}
	return c.ok(moods)
}

func (c *call) pathDate() (fit.Date, error) {
	date, err := fit.ParseDate(c.PathValue("date"))
	if err != nil {
		return 0, &problem{Status: http.StatusBadRequest}
	}
	return date, nil
}

func (a *API) mood(c *call) error {
	date, err := c.pathDate()
	if err != nil {
		return err
	}
	mood, err := a.store.Mood(c.Context(), c.user, date)
	if err != nil {
		return err
	}
	return c.ok(mood)
}

// saveMood sets the mood of a day: it is added (201) or replaced (200).
func (a *API) saveMood(c *call) error {
	date, err := c.pathDate()
	if err != nil {
		return err
	}
	var form struct {
		Score int
		Note  *string
	}
	if err := c.read(&form); err != nil {
		return err
	}
	errs := fit.Errors{}
	errs.CheckMood(date, form.Score, form.Note, utcToday())
	if err := invalid(errs); err != nil {
		return err
	}
	mood := fit.Mood{Date: date, Score: form.Score, Note: trimmed(form.Note), UpdatedAt: fit.Now()}
	created, err := a.store.SaveMood(c.Context(), c.user, mood)
	if err != nil {
		return err
	}
	if created {
		return c.created("/api/mood/"+date.String(), mood)
	}
	return c.ok(mood)
}

func (a *API) deleteMood(c *call) error {
	date, err := c.pathDate()
	if err != nil {
		return err
	}
	if err := a.store.DeleteMood(c.Context(), c.user, date); err != nil {
		return err
	}
	return c.noContent()
}

// ---- Weekly goals ----

// Every call takes ?today=, the browser's local day, so "this week" matches what the user sees.

type goalResponse struct {
	ID        uuid.UUID        `json:"id"`
	Metric    fit.GoalMetric   `json:"metric"`
	Type      *fit.RoutineType `json:"type"`
	Target    fit.Num          `json:"target"`
	StartDate fit.Date         `json:"startDate"`
	EndDate   *fit.Date        `json:"endDate"`
	Ended     bool             `json:"ended"`
	Status    fit.GoalStatus   `json:"status"`
}

func toGoalResponse(g *fit.Goal, workouts []*fit.Workout, today fit.Date) goalResponse {
	return goalResponse{g.ID, g.Metric, g.Type, g.Target, g.StartDate, g.EndDate, g.HasEnded(today), g.Status(workouts, today)}
}

type goalForm struct {
	Metric  fit.GoalMetric
	Type    *fit.RoutineType
	Target  fit.Num
	EndDate *fit.Date
}

// apply copies the form onto the goal, or tells what is wrong with it.
func (f *goalForm) apply(g *fit.Goal, today fit.Date) error {
	oldEnd := g.EndDate
	g.Metric, g.Type, g.Target, g.EndDate = f.Metric, f.Type, f.Target, f.EndDate
	errs := fit.Errors{}
	errs.CheckGoal(g, oldEnd, today)
	return invalid(errs)
}

// listGoals lists the running goals (oldest first), then the ended ones (latest first).
func (a *API) listGoals(c *call) error {
	today, err := c.localToday()
	if err != nil {
		return err
	}
	goals, err1 := a.store.Goals(c.Context(), c.user)
	workouts, err2 := a.store.FinishedWorkouts(c.Context(), c.user)
	if err := errors.Join(err1, err2); err != nil {
		return err
	}
	slices.SortStableFunc(goals, func(a, b *fit.Goal) int {
		switch {
		case a.HasEnded(today) && b.HasEnded(today):
			return cmp.Compare(*b.EndDate, *a.EndDate)
		case a.HasEnded(today):
			return 1
		case b.HasEnded(today):
			return -1
		default:
			return 0
		}
	})
	list := make([]goalResponse, len(goals))
	for i, g := range goals {
		list[i] = toGoalResponse(g, workouts, today)
	}
	return c.ok(list)
}

func (a *API) addGoal(c *call) error {
	today, err := c.localToday()
	if err != nil {
		return err
	}
	var form goalForm
	if err := c.read(&form); err != nil {
		return err
	}
	now := fit.Now()
	goal := &fit.Goal{ID: fit.NewID(), UserID: c.user, StartDate: today, CreatedAt: now, UpdatedAt: now}
	if err := form.apply(goal, today); err != nil {
		return err
	}
	if err := a.store.SaveGoal(c.Context(), goal); err != nil {
		return err
	}
	c.w.Header().Set("Location", "/api/goals/"+goal.ID.String())
	return a.answerGoal(c, http.StatusCreated, goal, today)
}

// changeGoal also re-judges earlier weeks: only one version of a goal is kept.
func (a *API) changeGoal(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	today, err := c.localToday()
	if err != nil {
		return err
	}
	var form goalForm
	if err := c.read(&form); err != nil {
		return err
	}
	var goal *fit.Goal
	err = a.store.InTx(c.Context(), func(tx *store.Store) error {
		if goal, err = tx.GoalForUpdate(c.Context(), c.user, id); err != nil {
			return err
		}
		if err := form.apply(goal, today); err != nil {
			return err
		}
		goal.UpdatedAt = fit.Now()
		return tx.SaveGoal(c.Context(), goal)
	})
	if err != nil {
		return err
	}
	return a.answerGoal(c, http.StatusOK, goal, today)
}

func (a *API) answerGoal(c *call, status int, g *fit.Goal, today fit.Date) error {
	workouts, err := a.store.FinishedWorkouts(c.Context(), c.user)
	if err != nil {
		return err
	}
	return c.json(status, toGoalResponse(g, workouts, today))
}

func (a *API) deleteGoal(c *call) error { return c.delete(a.store.DeleteGoal) }

// ---- Monthly challenges ----

// Every call takes ?today=, the browser's local day, so "this month" matches what the user sees.

type challengeResponse struct {
	Month       fit.Date            `json:"month"` // its first day
	Metric      fit.ChallengeMetric `json:"metric"`
	Target      fit.Num             `json:"target"`
	Value       fit.Num             `json:"value"`
	CompletedOn *fit.Date           `json:"completedOn"`
}

// challengesWithProgress lists the user's challenges, newest month first.
func (a *API) challengesWithProgress(c *call, workouts []*fit.Workout, moodDays []fit.Date) ([]challengeResponse, error) {
	challenges, err := a.store.Challenges(c.Context(), c.user)
	list := make([]challengeResponse, len(challenges))
	for i, ch := range challenges {
		value, completedOn := ch.Progress(workouts, moodDays)
		list[i] = challengeResponse{ch.Month, ch.Metric, ch.Target, value, completedOn}
	}
	return list, err
}

func (a *API) challenges(c *call) error {
	today, err := c.localToday()
	if err != nil {
		return err
	}
	return a.answerChallenges(c, today)
}

// answerChallenges answers with everything the app shows about challenges.
func (a *API) answerChallenges(c *call, today fit.Date) error {
	workouts, err1 := a.store.FinishedWorkouts(c.Context(), c.user)
	moodDays, err2 := a.store.MoodDays(c.Context(), c.user)
	if err := errors.Join(err1, err2); err != nil {
		return err
	}
	all, err := a.challengesWithProgress(c, workouts, moodDays)
	if err != nil {
		return err
	}
	month := today.StartOfMonth()
	answer := struct {
		Month          fit.Date                  `json:"month"`
		DaysInMonth    int                       `json:"daysInMonth"`
		Today          fit.Date                  `json:"today"`
		CanChangeUntil fit.Date                  `json:"canChangeUntil"`
		CanChange      bool                      `json:"canChange"`
		Current        *challengeResponse        `json:"current"`
		Suggestions    []fit.ChallengeSuggestion `json:"suggestions"`
		Past           []challengeResponse       `json:"past"` // earlier months, newest first
	}{
		Month: month, DaysInMonth: month.DaysInMonth(), Today: today,
		CanChangeUntil: month + fit.LastChangeDay - 1, CanChange: fit.CanChangeChallenge(today),
		Suggestions: fit.SuggestChallenges(workouts, moodDays, today), Past: []challengeResponse{},
	}
	for _, ch := range all {
		if ch.Month == month {
			answer.Current = &ch
		} else if ch.Month < month {
			answer.Past = append(answer.Past, ch)
		}
	}
	return c.ok(answer)
}

func challengeLocked(month fit.Date) error {
	return &problem{
		Status: http.StatusConflict,
		Title:  "This month's challenge is set",
		Detail: fmt.Sprintf("A challenge can be changed until the %dth of %s.", fit.LastChangeDay, month.Month()),
	}
}

// pickChallenge picks this month's challenge, or picks again (until the 7th). Picking the first one late is
// fine; it is just set from the start.
func (a *API) pickChallenge(c *call) error {
	today, err := c.localToday()
	if err != nil {
		return err
	}
	var form struct {
		Metric fit.ChallengeMetric
		Target fit.Num
	}
	if err := c.read(&form); err != nil {
		return err
	}
	month := today.StartOfMonth()
	errs := fit.Errors{}
	errs.CheckChallenge(form.Metric, form.Target, month)
	if err := invalid(errs); err != nil {
		return err
	}
	saved, err := a.store.PickChallenge(c.Context(), c.user, month, form.Metric, form.Target, fit.CanChangeChallenge(today))
	if err != nil {
		return err
	}
	if !saved {
		return challengeLocked(month)
	}
	return a.answerChallenges(c, today)
}

func (a *API) dropChallenge(c *call) error {
	today, err := c.localToday()
	if err != nil {
		return err
	}
	month := today.StartOfMonth()
	if _, err := a.store.Challenge(c.Context(), c.user, month); err != nil {
		return err
	}
	if !fit.CanChangeChallenge(today) {
		return challengeLocked(month)
	}
	if err := a.store.DeleteChallenge(c.Context(), c.user, month); err != nil {
		return err
	}
	return c.noContent()
}

// ---- Achievements ----

type achievementResponse struct {
	fit.Achievement
	IsNew     bool                 `json:"isNew"`     // reached, but not shown to the user yet
	Month     *fit.Date            `json:"month"`     // for a completed monthly challenge: its month
	Challenge *fit.ChallengeMetric `json:"challenge"` // and what it counted
}

// challengeKey is the achievement of a completed monthly challenge: "Challenge:2026-12".
func challengeKey(month fit.Date) string { return "Challenge:" + month.String()[:len("2026-12")] }

var isChallengeKey = regexp.MustCompile(`^Challenge:[0-9]{4}-[0-9]{2}$`).MatchString

func (a *API) achievements(c *call) error {
	today, err := c.localToday()
	if err != nil {
		return err
	}
	ctx := c.Context()
	workouts, err1 := a.store.FinishedWorkouts(ctx, c.user)
	moodDays, err2 := a.store.MoodDays(ctx, c.user)
	goals, err3 := a.store.Goals(ctx, c.user)
	seen, err4 := a.store.SeenAchievements(ctx, c.user)
	days := []uuid.UUID{}
	for _, w := range workouts {
		if w.ProgramDayID != nil {
			days = append(days, *w.ProgramDayID)
		}
	}
	programOf, programDays, err5 := a.store.ProgramsOfDays(ctx, days)
	challenges, err6 := a.challengesWithProgress(c, workouts, moodDays)
	if err := errors.Join(err1, err2, err3, err4, err5, err6); err != nil {
		return err
	}

	list := []achievementResponse{}
	for _, one := range fit.ComputeAchievements(fit.AchievementData{
		Workouts: workouts, MoodDays: moodDays, Goals: goals, ProgramOfDay: programOf, ProgramDays: programDays,
	}, today) {
		list = append(list, achievementResponse{Achievement: one, IsNew: one.AchievedOn != nil && !seen[one.Key]})
	}
	// Completed monthly challenges count as achievements too, newest month first.
	for _, ch := range challenges {
		if ch.CompletedOn != nil {
			key := challengeKey(ch.Month)
			list = append(list, achievementResponse{
				Achievement: fit.Achievement{Key: key, Metric: fit.AchieveChallenge, Target: ch.Target, Value: ch.Value, AchievedOn: ch.CompletedOn},
				IsNew:       !seen[key], Month: &ch.Month, Challenge: &ch.Metric,
			})
		}
	}
	return c.ok(list)
}

// achievementsSeen is called after the app showed them. Unknown keys are ignored; seeing one twice is fine.
func (a *API) achievementsSeen(c *call) error {
	var form struct{ Keys []string }
	if err := c.read(&form); err != nil {
		return err
	}
	keys := slices.DeleteFunc(form.Keys, func(k string) bool { return !fit.IsAchievementKey(k) && !isChallengeKey(k) })
	if err := a.store.MarkAchievementsSeen(c.Context(), c.user, listOf(keys)); err != nil {
		return err
	}
	return c.noContent()
}

// ---- Body measurements, in kg, % and cm ----

func (a *API) listMeasurements(c *call) error {
	list, err := a.store.Measurements(c.Context(), c.user)
	if err != nil {
		return err
	}
	return c.ok(list)
}

// addMeasurements logs several numbers for one day: { "date": "2026-12-22", "values": { "Weight": 72.4 } }.
func (a *API) addMeasurements(c *call) error {
	var form struct {
		Date   fit.Date
		Values map[fit.MeasurementKind]fit.Num
	}
	if err := c.read(&form); err != nil {
		return err
	}
	errs := fit.Errors{}
	errs.CheckMeasurements(form.Date, form.Values, utcToday())
	if err := invalid(errs); err != nil {
		return err
	}
	saved := []fit.Measurement{}
	err := a.store.InTx(c.Context(), func(tx *store.Store) error {
		for kind, value := range form.Values {
			m, err := tx.SaveMeasurement(c.Context(), c.user, fit.Measurement{ID: fit.NewID(), Date: form.Date, Kind: kind, Value: value.RoundHalfUp(2)})
			if err != nil {
				return err
			}
			saved = append(saved, m)
		}
		return nil
	})
	if err != nil {
		return err
	}
	slices.SortFunc(saved, func(a, b fit.Measurement) int { return cmp.Compare(a.Kind, b.Kind) })
	return c.ok(saved)
}

func (a *API) deleteMeasurement(c *call) error { return c.delete(a.store.DeleteMeasurement) }
