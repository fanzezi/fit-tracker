package api

import (
	"errors"
	"log/slog"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/garmin"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

// garminSyncMax is how many of the latest activities a sync looks at.
const garminSyncMax = 50

// setGarminSync turns importing new runs by themselves on, from today, or off.
func (a *API) setGarminSync(c *call, _ *garmin.Client) error {
	today, err := c.localToday()
	if err != nil {
		return err
	}
	var form struct{ Automatic bool }
	if err := c.read(&form); err != nil {
		return err
	}
	if form.Automatic {
		err = a.store.StartGarminSync(c.Context(), c.user, today)
	} else {
		err = a.store.StopGarminSync(c.Context(), c.user)
	}
	if err != nil {
		return err
	}
	return c.noContent()
}

type garminSynced struct {
	Imported []sameDay `json:"imported"` // the new workouts, newest first
	Waiting  int       `json:"waiting"`  // runs on a day with a workout they may be: you say which
	Refused  bool      `json:"refused"`  // Garmin doesn't accept the key any more
}

// syncGarmin imports the new runs of whoever connected Garmin and turned that on. For anyone else it does nothing, so the app can ask
// every time it opens.
func (a *API) syncGarmin(c *call) error {
	result := garminSynced{Imported: []sameDay{}}
	client, err := a.garminClient(c)
	if errors.Is(err, store.ErrNotFound) {
		return c.ok(result)
	}
	if err != nil {
		return err
	}
	since, on, err := a.store.GarminSyncSince(c.Context(), c.user)
	if err != nil {
		return err
	}
	if !on {
		return c.ok(result)
	}
	activities, err := client.Activities(c.Context(), 0, garminSyncMax)
	if errors.Is(err, garmin.ErrRefused) {
		slog.Warn("Garmin refused the key")
		result.Refused = true
		return c.ok(result)
	}
	if err != nil {
		return garminProblem(c, err)
	}

	var runs []*garmin.Activity
	var ids []int64
	var last fit.Date
	for i := range activities {
		run := &activities[i]
		day, err := run.Day()
		if err != nil || day < since || run.Type() != fit.Running {
			continue
		}
		runs, ids, last = append(runs, run), append(ids, run.ID), max(last, day)
	}
	if len(runs) == 0 {
		return c.ok(result)
	}
	handled, err1 := a.store.GarminActivities(c.Context(), c.user, ids)
	taken, err2 := a.store.GarminWorkouts(c.Context(), c.user)
	workouts, err3 := a.store.WorkoutsBetween(c.Context(), c.user, since, last)
	if err := errors.Join(err1, err2, err3); err != nil {
		return err
	}
	logged := map[fit.Date]bool{} // days with a workout that isn't from Garmin
	for _, w := range workouts {
		if !taken[w.ID] {
			logged[w.Date] = true
		}
	}

	for _, run := range runs {
		workout := run.Workout(utcToday())
		if _, before := handled[run.ID]; before || workout == nil {
			continue
		}
		if logged[workout.Date] {
			result.Waiting++
			continue
		}
		err := a.saveGarmin(c, run.ID, workout)
		if store.IsDuplicate(err) {
			continue // another tab or device was first
		}
		if err != nil {
			return err
		}
		result.Imported = append(result.Imported, sameDay{workout.ID, workout.Name})
	}
	return c.ok(result)
}

// saveGarmin saves a workout made from an activity, and remembers that it was.
func (a *API) saveGarmin(c *call, activity int64, workout *fit.Workout) error {
	now := fit.Now()
	workout.ID, workout.UserID, workout.CreatedAt, workout.UpdatedAt = fit.NewID(), c.user, now, now
	return a.store.InTx(c.Context(), func(tx *store.Store) error {
		if err := tx.SaveWorkout(c.Context(), workout); err != nil {
			return err
		}
		return tx.AddGarminActivity(c.Context(), c.user, store.GarminActivity{ActivityID: activity, WorkoutID: &workout.ID, Imported: true})
	})
}
