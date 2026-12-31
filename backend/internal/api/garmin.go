package api

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"

	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/garmin"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

const (
	garminPage   = 20
	garminMaxAgo = 100_000 // further back than anyone's activities go
)

const (
	garminNew      = "new"
	garminImported = "imported"
	garminLinked   = "linked" // to a workout that was already logged
	garminSkipped  = "skipped"
)

type garminActivity struct {
	ID              string          `json:"id"` // a text: too large for a JavaScript number to be sure of
	Date            fit.Date        `json:"date"`
	Name            string          `json:"name"`
	Kind            string          `json:"kind"` // "Trail running"
	Type            fit.RoutineType `json:"type"`
	DistanceKm      *fit.Num        `json:"distanceKm"`
	DurationMinutes *fit.Num        `json:"durationMinutes"`
	Status          string          `json:"status"`
	WorkoutID       *uuid.UUID      `json:"workoutId"`
	CanImport       bool            `json:"canImport"`
	SameDay         []sameDay       `json:"sameDay"` // workouts of that day it may be, and the one it is linked to
}

type sameDay struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

// garminActivities are your latest activities at Garmin, after the first ?skip=, and what you did with them.
func (a *API) garminActivities(c *call, client *garmin.Client) error {
	skip := 0
	if text := c.URL.Query().Get("skip"); text != "" {
		var err error
		if skip, err = strconv.Atoi(text); err != nil || skip < 0 || skip > garminMaxAgo {
			return &problem{Status: http.StatusBadRequest}
		}
	}
	// One more than we show tells whether there are older ones.
	activities, err := client.Activities(c.Context(), skip, garminPage+1)
	if err != nil {
		return garminProblem(c, err)
	}
	more := len(activities) > garminPage
	activities = activities[:min(len(activities), garminPage)]

	ids := make([]int64, len(activities))
	var first, last fit.Date
	for i, activity := range activities {
		ids[i] = activity.ID
		if day, err := activity.Day(); err == nil {
			if first == 0 || day < first {
				first = day
			}
			last = max(last, day)
		}
	}
	handled, err1 := a.store.GarminActivities(c.Context(), c.user, ids)
	taken, err2 := a.store.GarminWorkouts(c.Context(), c.user)
	workouts, err3 := a.store.WorkoutsBetween(c.Context(), c.user, first, last)
	if err := errors.Join(err1, err2, err3); err != nil {
		return err
	}
	free := map[fit.Date][]sameDay{}
	names := map[uuid.UUID]string{}
	for _, w := range workouts {
		names[w.ID] = w.Name
		if !taken[w.ID] {
			free[w.Date] = append(free[w.Date], sameDay{w.ID, w.Name})
		}
	}

	list := []garminActivity{}
	for _, activity := range activities {
		day, err := activity.Day()
		if err != nil {
			slog.Warn("left out a Garmin activity without a date", "activity", activity.ID)
			continue
		}
		values := activity.Values()
		item := garminActivity{
			ID: strconv.FormatInt(activity.ID, 10), Date: day, Name: activity.Name(), Kind: activity.Exercise(), Type: activity.Type(),
			DistanceKm: values.DistanceKm, DurationMinutes: values.DurationMinutes,
			Status: garminNew, SameDay: listOf(free[day]), CanImport: activity.Workout(utcToday()) != nil,
		}
		if before, ok := handled[activity.ID]; ok {
			item.WorkoutID = before.WorkoutID
			switch {
			case before.WorkoutID == nil:
				item.Status = garminSkipped
			case before.Imported:
				item.Status = garminImported
			default:
				item.Status = garminLinked
				if name, ok := names[*before.WorkoutID]; ok {
					item.SameDay = append([]sameDay{{*before.WorkoutID, name}}, item.SameDay...)
				}
			}
		}
		list = append(list, item)
	}
	return c.ok(struct {
		Activities []garminActivity `json:"activities"`
		Next       *int             `json:"next"` // the ?skip= for older ones; null when these were the last
	}{list, nextPage(skip, more)})
}

func nextPage(skip int, more bool) *int {
	if !more {
		return nil
	}
	next := skip + garminPage
	return &next
}

// garminID is the activity in the address.
func (c *call) garminID() (int64, error) {
	id, err := strconv.ParseInt(c.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, store.ErrNotFound
	}
	return id, nil
}

// importGarmin makes a workout of an activity. The numbers come from Garmin, not from the browser.
func (a *API) importGarmin(c *call, client *garmin.Client) error {
	id, err := c.garminID()
	if err != nil {
		return err
	}
	var form struct{ Date fit.Date } // Garmin finds activities by day
	if err := c.read(&form); err != nil {
		return err
	}
	activity, err := client.Activity(c.Context(), id, form.Date)
	if err != nil {
		return garminProblem(c, err)
	}
	workout := activity.Workout(utcToday())
	if workout == nil {
		return refuse(http.StatusConflict, "This activity can't be imported.")
	}
	err = a.saveGarmin(c, id, workout)
	return c.garminDone(err, garminImported, &workout.ID)
}

// linkGarmin says which workout an activity is. The workout stays as you logged it.
func (a *API) linkGarmin(c *call) error {
	id, err := c.garminID()
	if err != nil {
		return err
	}
	var form struct{ WorkoutID uuid.UUID }
	if err := c.read(&form); err != nil {
		return err
	}
	workout, err := a.store.Workout(c.Context(), c.user, form.WorkoutID)
	if err != nil {
		return err
	}
	err = a.store.AddGarminActivity(c.Context(), c.user, store.GarminActivity{ActivityID: id, WorkoutID: &workout.ID})
	return c.garminDone(err, garminLinked, &workout.ID)
}

func (a *API) skipGarmin(c *call) error {
	id, err := c.garminID()
	if err != nil {
		return err
	}
	err = a.store.AddGarminActivity(c.Context(), c.user, store.GarminActivity{ActivityID: id})
	return c.garminDone(err, garminSkipped, nil)
}

// forgetGarmin undoes skipping or linking.
func (a *API) forgetGarmin(c *call) error {
	id, err := c.garminID()
	if err != nil {
		return err
	}
	if err := a.store.ForgetGarminActivity(c.Context(), c.user, id); err != nil {
		return err
	}
	return c.noContent()
}

// garminDone answers with what became of the activity.
func (c *call) garminDone(err error, status string, workout *uuid.UUID) error {
	if store.IsDuplicate(err) {
		return refuse(http.StatusConflict, "This activity or workout was already handled. Reload the page to see how.")
	}
	if err != nil {
		return err
	}
	return c.ok(struct {
		Status    string     `json:"status"`
		WorkoutID *uuid.UUID `json:"workoutId"`
	}{status, workout})
}

// garminProblem says what is wrong at Garmin's side, in words the page can show.
func garminProblem(c *call, err error) error {
	switch {
	case errors.Is(err, garmin.ErrNotFound):
		return store.ErrNotFound
	case c.Context().Err() != nil:
		return err // the browser went away
	case errors.Is(err, garmin.ErrRefused):
		slog.Warn("Garmin refused the key")
		return refuse(http.StatusBadGateway, "Garmin doesn't accept your key. It may have expired: create a new one in Garmin Connect and connect again.")
	case errors.Is(err, garmin.ErrBusy):
		return refuse(http.StatusServiceUnavailable, "Garmin is getting too many requests. Try again in a while.")
	}
	slog.Error("Garmin request failed", "error", err)
	return refuse(http.StatusBadGateway, "Garmin can't be reached right now. Try again later.")
}
