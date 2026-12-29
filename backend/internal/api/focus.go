package api

import (
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

// Focus mode: a workout done one exercise at a time, logged set by set. It is a normal workout with
// InProgress set until you finish it, so it can be resumed on any device. Finished ones can be opened in
// focus mode again to edit.

const notInYourProgram = "That day isn't part of the program you're following."

type focusEntry struct {
	ID            uuid.UUID       `json:"id"`
	Name          string          `json:"name"`
	Plan          fit.Target      `json:"plan"`
	Dropset       bool            `json:"dropset"`
	SupersetGroup *int            `json:"supersetGroup"`
	Sets          []fit.Set       `json:"sets"`
	Last          *fit.SetHistory `json:"last"`
	Best          *fit.SetHistory `json:"best"`
}

type focusWorkout struct {
	ID           uuid.UUID    `json:"id"`
	Name         string       `json:"name"`
	Date         fit.Date     `json:"date"`
	InProgress   bool         `json:"inProgress"`
	CurrentEntry int          `json:"currentEntry"`
	Notes        *string      `json:"notes"`
	ProgramDayID *uuid.UUID   `json:"programDayId"`
	CreatedAt    time.Time    `json:"createdAt"`
	Entries      []focusEntry `json:"entries"`
}

// answerFocus answers with the workout plus, per exercise, your last and best set from earlier workouts.
func (a *API) answerFocus(c *call, status int, w *fit.Workout) error {
	earlier, err := a.store.EarlierWorkoutsLike(c.Context(), w)
	if err != nil {
		return err
	}
	answer := focusWorkout{w.ID, w.Name, w.Date, w.InProgress, w.CurrentEntry, w.Notes, w.ProgramDayID, w.CreatedAt, make([]focusEntry, len(w.Entries))}
	for i, e := range w.Entries {
		last, best := fit.EarlierSets(e.Name, earlier)
		answer.Entries[i] = focusEntry{e.ID, e.Name, e.Plan, e.Dropset, e.SupersetGroup, listOf(e.Sets), last, best}
	}
	return c.json(status, answer)
}

// ongoing is the unfinished workout, for the "Ongoing workout" banner. 204 when there is none.
func (a *API) ongoing(c *call) error {
	w, err := a.store.OngoingWorkout(c.Context(), c.user)
	if errors.Is(err, store.ErrNotFound) {
		return c.noContent()
	}
	if err != nil {
		return err
	}
	started := 0
	for _, e := range w.Entries {
		if len(e.Sets) > 0 {
			started++
		}
	}
	return c.ok(struct {
		ID               uuid.UUID `json:"id"`
		Name             string    `json:"name"`
		StartedAt        time.Time `json:"startedAt"`
		ExerciseCount    int       `json:"exerciseCount"`
		ExercisesStarted int       `json:"exercisesStarted"`
		CurrentEntry     int       `json:"currentEntry"`
	}{w.ID, w.Name, w.CreatedAt, len(w.Entries), started, w.CurrentEntry})
}

// startFocus starts from a day of the program you follow, or from one of your gym routines.
func (a *API) startFocus(c *call) error {
	var form struct {
		ProgramDayID *uuid.UUID
		RoutineID    *uuid.UUID
		Today        *fit.Date
	}
	if err := c.read(&form); err != nil {
		return err
	}
	ongoing, err := a.store.OngoingWorkout(c.Context(), c.user)
	if err == nil {
		return &problem{
			Status:    http.StatusConflict,
			Detail:    fmt.Sprintf("You already have a workout in progress: %s.", ongoing.Name),
			WorkoutID: &ongoing.ID,
		}
	}
	if !errors.Is(err, store.ErrNotFound) {
		return err
	}

	today := utcToday()
	if form.Today != nil {
		if today = *form.Today; today > fit.LatestDate(utcToday()) {
			return invalidField("today", "That day is in the future.")
		}
	}

	now := fit.Now()
	w := &fit.Workout{ID: fit.NewID(), UserID: c.user, Type: fit.Gym, Date: today, InProgress: true, CreatedAt: now, UpdatedAt: now}
	switch {
	case form.ProgramDayID != nil:
		err = a.planFromProgram(c, w, *form.ProgramDayID)
	case form.RoutineID != nil:
		err = a.planFromRoutine(c, w, *form.RoutineID)
	default:
		err = invalidField("programDayId", "Pick a program day or a routine to start.")
	}
	if err != nil {
		return err
	}

	err = a.store.SaveWorkout(c.Context(), w)
	if store.IsDuplicate(err) {
		// Started twice at the same moment (two tabs): the database lets one win.
		return refuse(http.StatusConflict, "You already have a workout in progress.")
	}
	if err != nil {
		return err
	}
	c.w.Header().Set("Location", "/api/workouts/"+w.ID.String()+"/focus")
	return a.answerFocus(c, http.StatusCreated, w)
}

// followedDay finds a day of the program the user follows now.
func followedDay(c *call, db *store.Store, id uuid.UUID) (*fit.Enrollment, *fit.Program, *fit.ProgramDay, error) {
	enrollment, err := db.Enrollment(c.Context(), c.user)
	if err != nil {
		return nil, nil, nil, err
	}
	program, err := db.Program(c.Context(), c.user, enrollment.ProgramID)
	if err != nil {
		return nil, nil, nil, err
	}
	i := slices.IndexFunc(program.Days, func(d fit.ProgramDay) bool { return d.ID == id })
	if i < 0 {
		return nil, nil, nil, store.ErrNotFound
	}
	return enrollment, program, &program.Days[i], nil
}

func (a *API) planFromProgram(c *call, w *fit.Workout, dayID uuid.UUID) error {
	enrollment, program, day, err := followedDay(c, a.store, dayID)
	if errors.Is(err, store.ErrNotFound) {
		return invalidField("programDayId", notInYourProgram)
	}
	if err != nil {
		return err
	}
	// "Day 12 · Legs", or just "Day 48" when the plan gave the day no name.
	title := fmt.Sprintf("Day %d", day.DayNumber)
	if !strings.EqualFold(day.Name, title) {
		title += " · " + day.Name
	} else {
		title = day.Name
	}
	w.Name = fit.Shorten(program.Name+" · "+title, fit.NameMaxLength)
	w.ProgramDayID, w.EnrollmentID = &day.ID, &enrollment.ID
	for _, i := range day.Items {
		w.Entries = append(w.Entries, fit.Entry{
			ID: fit.NewID(), Name: i.Name, Dropset: i.Dropset, SupersetGroup: i.SupersetGroup,
			Plan: fit.Target{Sets: i.Sets, Reps: i.Reps, DurationMinutes: i.DurationMinutes},
		})
	}
	return nil
}

func (a *API) planFromRoutine(c *call, w *fit.Workout, routineID uuid.UUID) error {
	routine, err := a.store.Routine(c.Context(), c.user, routineID)
	switch {
	case errors.Is(err, store.ErrNotFound):
		return invalidField("routineId", "Routine not found.")
	case err != nil:
		return err
	case routine.Type != fit.Gym:
		return invalidField("routineId", "Focus mode is for gym routines.")
	case len(routine.Items) == 0:
		return invalidField("routineId", "This routine has no exercises yet.")
	}
	w.Name, w.RoutineID = routine.Name, &routine.ID
	for _, i := range routine.Items {
		plan := i.Target
		plan.DistanceKm = nil
		w.Entries = append(w.Entries, fit.Entry{ID: fit.NewID(), Name: i.Name, Plan: plan})
	}
	return nil
}

func (a *API) focus(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	w, err := a.store.Workout(c.Context(), c.user, id)
	if err != nil {
		return err
	}
	return a.answerFocus(c, http.StatusOK, w)
}

// saveFocus saves the sets (after every "Log set") and which exercise is in focus. Exercises left out stay
// as they are.
func (a *API) saveFocus(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	var form struct {
		CurrentEntry int
		Notes        *string
		Entries      []struct {
			ID   uuid.UUID
			Sets []fit.Set
		}
	}
	if err := c.read(&form); err != nil {
		return err
	}
	var w *fit.Workout
	err = a.store.InTx(c.Context(), func(tx *store.Store) error {
		if w, err = tx.WorkoutForUpdate(c.Context(), c.user, id); err != nil {
			return err
		}
		errs := fit.Errors{}
		errs.CheckNotes(form.Notes)
		for i, update := range form.Entries {
			key := fmt.Sprintf("entries[%d]", i)
			errs.CheckSets(update.Sets, key)
			e := slices.IndexFunc(w.Entries, func(e fit.Entry) bool { return e.ID == update.ID })
			if e < 0 {
				errs.Add(key+".id", "Unknown exercise.")
				continue
			}
			w.Entries[e].Sets, w.Entries[e].Actual = update.Sets, fit.Summarize(update.Sets)
		}
		if err := invalid(errs); err != nil {
			return err
		}
		w.CurrentEntry = max(0, min(form.CurrentEntry, len(w.Entries)-1))
		w.Notes = trimmed(form.Notes)
		w.UpdatedAt = fit.Now()
		return tx.SaveWorkout(c.Context(), w)
	})
	if err != nil {
		return err
	}
	return a.answerFocus(c, http.StatusOK, w)
}

// finishFocus ends the workout. Exercises without any logged set are dropped (you skipped them).
func (a *API) finishFocus(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	var form struct{ Date *fit.Date }
	if err := c.read(&form); err != nil {
		return err
	}
	var w *fit.Workout
	err = a.store.InTx(c.Context(), func(tx *store.Store) error {
		if w, err = tx.WorkoutForUpdate(c.Context(), c.user, id); err != nil {
			return err
		}
		if !w.InProgress {
			return refuse(http.StatusConflict, "This workout is already finished.")
		}
		if form.Date != nil {
			w.Date = *form.Date
		}
		if w.Date > fit.LatestDate(utcToday()) {
			return invalidField("date", "You can't log a workout for a future day.")
		}
		w.Entries = slices.DeleteFunc(w.Entries, func(e fit.Entry) bool { return len(e.Sets) == 0 })
		if len(w.Entries) == 0 {
			return invalidField("sets", "Log at least one set before finishing (or discard the workout).")
		}
		w.InProgress, w.CurrentEntry, w.UpdatedAt = false, 0, fit.Now()
		return tx.SaveWorkout(c.Context(), w)
	})
	if err != nil {
		return err
	}
	return a.answerWorkout(c, http.StatusOK, w)
}
