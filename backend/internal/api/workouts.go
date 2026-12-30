package api

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

const (
	defaultRangeDays = 30
	maxRangeDays     = 366
)

// ---- Routines ----

type routineSummary struct {
	ID        uuid.UUID       `json:"id"`
	Name      string          `json:"name"`
	Type      fit.RoutineType `json:"type"`
	ItemCount int             `json:"itemCount"`
	UpdatedAt time.Time       `json:"updatedAt"`
}

type routineDetail struct {
	ID        uuid.UUID         `json:"id"`
	Name      string            `json:"name"`
	Type      fit.RoutineType   `json:"type"`
	Notes     *string           `json:"notes"`
	Items     []fit.RoutineItem `json:"items"`
	CreatedAt time.Time         `json:"createdAt"`
	UpdatedAt time.Time         `json:"updatedAt"`
}

func toRoutineDetail(r *fit.Routine) routineDetail {
	return routineDetail{r.ID, r.Name, r.Type, r.Notes, r.Items, r.CreatedAt, r.UpdatedAt}
}

// routineForm is used for both adding and changing. Items replace the existing list.
type routineForm struct {
	Name  string
	Type  fit.RoutineType
	Notes *string
	Items []struct {
		Name   string
		Target fit.Target
	}
}

func (f *routineForm) check() error {
	errs := fit.Errors{}
	errs.CheckName(f.Name)
	errs.CheckNotes(f.Notes)
	items := make([]fit.ExerciseInput, len(f.Items))
	for i, item := range f.Items {
		items[i] = fit.ExerciseInput{Name: item.Name, Values: item.Target}
	}
	errs.CheckExercises(f.Type, items, "target")
	return invalid(errs)
}

func (f *routineForm) apply(r *fit.Routine) {
	r.Name, r.Type, r.Notes = strings.TrimSpace(f.Name), f.Type, trimmed(f.Notes)
	r.Items = make([]fit.RoutineItem, len(f.Items))
	for i, item := range f.Items {
		r.Items[i] = fit.RoutineItem{ID: fit.NewID(), Name: strings.TrimSpace(item.Name), Target: item.Target}
	}
}

func trimmed(s *string) *string {
	if s == nil {
		return nil
	}
	return optional(*s)
}

func (a *API) listRoutines(c *call) error {
	routines, err := a.store.RoutinesByChange(c.Context(), c.user)
	if err != nil {
		return err
	}
	list := make([]routineSummary, len(routines))
	for i, r := range routines {
		list[i] = routineSummary{r.ID, r.Name, r.Type, len(r.Items), r.UpdatedAt}
	}
	return c.ok(list)
}

func (a *API) routine(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	routine, err := a.store.Routine(c.Context(), c.user, id)
	if err != nil {
		return err
	}
	return c.ok(toRoutineDetail(routine))
}

func (a *API) addRoutine(c *call) error {
	var form routineForm
	if err := c.read(&form); err != nil {
		return err
	}
	if err := form.check(); err != nil {
		return err
	}
	now := fit.Now()
	routine := &fit.Routine{ID: fit.NewID(), UserID: c.user, CreatedAt: now, UpdatedAt: now}
	form.apply(routine)
	if err := a.store.SaveRoutine(c.Context(), routine); err != nil {
		return err
	}
	return c.created("/api/routines/"+routine.ID.String(), toRoutineDetail(routine))
}

func (a *API) changeRoutine(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	var form routineForm
	if err := c.read(&form); err != nil {
		return err
	}
	var routine *fit.Routine
	err = a.store.InTx(c.Context(), func(tx *store.Store) error {
		if routine, err = tx.RoutineForUpdate(c.Context(), c.user, id); err != nil {
			return err
		}
		if err := form.check(); err != nil {
			return err
		}
		form.apply(routine)
		routine.UpdatedAt = fit.Now()
		return tx.SaveRoutine(c.Context(), routine)
	})
	if err != nil {
		return err
	}
	return c.ok(toRoutineDetail(routine))
}

func (a *API) deleteRoutine(c *call) error { return c.delete(a.store.DeleteRoutine) }

// delete removes the thing with the id in the address, if it is the user's.
func (c *call) delete(remove deleteFunc) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	if err := remove(c.Context(), c.user, id); err != nil {
		return err
	}
	return c.noContent()
}

// ---- Logged workouts ----

type workoutSummary struct {
	ID              uuid.UUID       `json:"id"`
	Date            fit.Date        `json:"date"`
	Name            string          `json:"name"`
	Type            fit.RoutineType `json:"type"`
	RoutineID       *uuid.UUID      `json:"routineId"`
	ExerciseCount   int             `json:"exerciseCount"`
	VolumeKg        fit.Num         `json:"volumeKg"`
	DistanceKm      fit.Num         `json:"distanceKm"`
	DurationMinutes fit.Num         `json:"durationMinutes"`
}

type workoutItem struct {
	ID     uuid.UUID  `json:"id"`
	Name   string     `json:"name"`
	Actual fit.Target `json:"actual"`
	Sets   []fit.Set  `json:"sets"` // empty when it was logged as one line
}

type workoutDetail struct {
	ID           uuid.UUID       `json:"id"`
	Date         fit.Date        `json:"date"`
	Name         string          `json:"name"`
	Type         fit.RoutineType `json:"type"`
	RoutineID    *uuid.UUID      `json:"routineId"`
	Notes        *string         `json:"notes"`
	Items        []workoutItem   `json:"items"`
	CreatedAt    time.Time       `json:"createdAt"`
	UpdatedAt    time.Time       `json:"updatedAt"`
	ProgramDayID *uuid.UUID      `json:"programDayId"`
	PerSet       bool            `json:"perSet"` // logged in focus mode: edit it there, not in the form
	InProgress   bool            `json:"inProgress"`
	Records      []fit.NewRecord `json:"records"` // personal records this workout set
}

// answerWorkout answers with a workout and the records it set.
func (a *API) answerWorkout(c *call, status int, w *fit.Workout) error {
	detail := workoutDetail{
		ID: w.ID, Date: w.Date, Name: w.Name, Type: w.Type, RoutineID: w.RoutineID, Notes: w.Notes,
		Items: make([]workoutItem, len(w.Entries)), CreatedAt: w.CreatedAt, UpdatedAt: w.UpdatedAt,
		ProgramDayID: w.ProgramDayID, PerSet: w.FromFocusMode(), InProgress: w.InProgress, Records: []fit.NewRecord{},
	}
	for i, e := range w.Entries {
		detail.Items[i] = workoutItem{e.ID, e.Name, e.Actual, listOf(e.Sets)}
	}
	if !w.InProgress {
		workouts, err := a.store.FinishedWorkouts(c.Context(), c.user)
		if err != nil {
			return err
		}
		detail.Records = fit.RecordsSetIn(w.ID, workouts)
	}
	return c.json(status, detail)
}

// listWorkouts lists ?from= up to and including ?to=, newest first. Without them: the last 30 days.
func (a *API) listWorkouts(c *call) error {
	from, to, err := c.dateRange()
	if err != nil {
		return err
	}
	if from > to || int(to-from)+1 > maxRangeDays {
		return invalidField("from", fmt.Sprintf("'from' must be on or before 'to', and the range at most %d days.", maxRangeDays))
	}
	workouts, err := a.store.WorkoutsBetween(c.Context(), c.user, from, to)
	if err != nil {
		return err
	}
	list := make([]workoutSummary, len(workouts))
	for i, w := range workouts {
		list[i] = workoutSummary{w.ID, w.Date, w.Name, w.Type, w.RoutineID, len(w.Entries), w.VolumeKg(), w.DistanceKm(), w.Minutes()}
	}
	return c.ok(list)
}

func (c *call) dateRange() (from, to fit.Date, err error) {
	start, err1 := c.queryDate("from")
	end, err2 := c.queryDate("to")
	if err := errors.Join(err1, err2); err != nil {
		return 0, 0, err
	}
	to = fit.LatestDate(utcToday())
	if end != nil {
		to = *end
	}
	from = to - (defaultRangeDays - 1)
	if start != nil {
		from = *start
	}
	return from, to, nil
}

func (a *API) workout(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	workout, err := a.store.Workout(c.Context(), c.user, id)
	if err != nil {
		return err
	}
	return a.answerWorkout(c, http.StatusOK, workout)
}

// workoutForm is used for both adding and changing. Items replace the existing list.
type workoutForm struct {
	Date      fit.Date
	RoutineID *uuid.UUID
	Name      string
	Type      fit.RoutineType
	Notes     *string
	Items     []struct {
		Name   string
		Actual fit.Target
		Sets   []fit.Set // when the sets differed; then Actual only has the time and distance
	}
	ProgramDayID *uuid.UUID // the day of the program you follow that this workout completes, if any
}

// saveInto checks the form, copies it onto the workout and saves that.
func (f *workoutForm) saveInto(c *call, tx *store.Store, w *fit.Workout) error {
	errs := fit.Errors{}
	enrollment, err := f.enrollment(c, tx, w, errs)
	if err != nil {
		return err
	}
	errs.CheckWorkoutDate(f.Date, utcToday())
	errs.CheckName(f.Name)
	errs.CheckNotes(f.Notes)
	if f.RoutineID != nil {
		if _, err := tx.Routine(c.Context(), c.user, *f.RoutineID); errors.Is(err, store.ErrNotFound) {
			errs.Add("routineId", "Routine not found.")
		} else if err != nil {
			return err
		}
	}
	items := make([]fit.ExerciseInput, len(f.Items))
	for i, item := range f.Items {
		items[i] = fit.ExerciseInput{Name: item.Name, Values: item.Actual, Sets: item.Sets}
	}
	errs.CheckExercises(f.Type, items, "actual")
	if err := invalid(errs); err != nil {
		return err
	}

	w.ProgramDayID, w.EnrollmentID = f.ProgramDayID, enrollment
	w.Date, w.RoutineID, w.Name, w.Type, w.Notes = f.Date, f.RoutineID, strings.TrimSpace(f.Name), f.Type, trimmed(f.Notes)
	w.Entries = make([]fit.Entry, len(f.Items))
	for i, item := range f.Items {
		actual := item.Actual
		if len(item.Sets) > 0 {
			actual = fit.Summarize(item.Sets)
			actual.DistanceKm = item.Actual.DistanceKm
			if item.Actual.DurationMinutes != nil {
				actual.DurationMinutes = item.Actual.DurationMinutes
			}
		}
		w.Entries[i] = fit.Entry{ID: fit.NewID(), Name: strings.TrimSpace(item.Name), Actual: actual, Sets: item.Sets}
	}
	return tx.SaveWorkout(c.Context(), w)
}

// enrollment finds the run through the program that this workout counts for. Keeping a link that is already
// there is always fine (even after switching programs); a new one must be to a day of the program you follow now.
func (f *workoutForm) enrollment(c *call, tx *store.Store, w *fit.Workout, errs fit.Errors) (*uuid.UUID, error) {
	if f.ProgramDayID == nil {
		return nil, nil
	}
	if w.ProgramDayID != nil && *w.ProgramDayID == *f.ProgramDayID {
		return w.EnrollmentID, nil
	}
	enrollment, _, _, err := followedDay(c, tx, *f.ProgramDayID)
	if errors.Is(err, store.ErrNotFound) {
		errs.Add("programDayId", notInYourProgram)
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &enrollment.ID, nil
}

func (a *API) addWorkout(c *call) error {
	var form workoutForm
	if err := c.read(&form); err != nil {
		return err
	}
	now := fit.Now()
	workout := &fit.Workout{ID: fit.NewID(), UserID: c.user, CreatedAt: now, UpdatedAt: now}
	if err := form.saveInto(c, a.store, workout); err != nil {
		return err
	}
	c.w.Header().Set("Location", "/api/workouts/"+workout.ID.String())
	return a.answerWorkout(c, http.StatusCreated, workout)
}

func (a *API) changeWorkout(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	var form workoutForm
	if err := c.read(&form); err != nil {
		return err
	}
	var workout *fit.Workout
	err = a.store.InTx(c.Context(), func(tx *store.Store) error {
		if workout, err = tx.WorkoutForUpdate(c.Context(), c.user, id); err != nil {
			return err
		}
		if workout.InProgress || workout.FromFocusMode() {
			// The form doesn't know the plan, supersets and drop sets; these are edited in focus mode.
			return refuse(http.StatusConflict, "This workout was logged in focus mode. Edit it there.")
		}
		workout.UpdatedAt = fit.Now()
		return form.saveInto(c, tx, workout)
	})
	if err != nil {
		return err
	}
	return a.answerWorkout(c, http.StatusOK, workout)
}

func (a *API) deleteWorkout(c *call) error { return c.delete(a.store.DeleteWorkout) }

// impact is what a finished workout did for your goals and challenge.
func (a *API) impact(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	today, err := c.localToday()
	if err != nil {
		return err
	}
	ctx := c.Context()
	workout, err := a.store.Workout(ctx, c.user, id)
	if err != nil {
		return err
	}
	challenge, err := a.store.Challenge(ctx, c.user, workout.Date.StartOfMonth())
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return err
	}
	goals, err1 := a.store.Goals(ctx, c.user)
	workouts, err2 := a.store.FinishedWorkouts(ctx, c.user)
	moodDays, err3 := a.store.MoodDays(ctx, c.user)
	if err := errors.Join(err1, err2, err3); err != nil {
		return err
	}
	return c.ok(fit.ImpactOf(workout, goals, challenge, workouts, moodDays, today))
}

// ---- Numbers from your workouts ----

// stats is the dashboard. ?today= is the browser's day.
func (a *API) stats(c *call) error {
	today, err := c.queryDate("today")
	if err != nil {
		return err
	}
	if today == nil {
		utc := utcToday()
		today = &utc
	}
	workouts, err := a.store.FinishedWorkouts(c.Context(), c.user)
	if err != nil {
		return err
	}
	return c.ok(fit.ComputeStats(workouts, *today))
}

func (a *API) records(c *call) error {
	workouts, err := a.store.FinishedWorkouts(c.Context(), c.user)
	if err != nil {
		return err
	}
	return c.ok(fit.CurrentRecords(workouts))
}

func (a *API) listExercises(c *call) error {
	workouts, err := a.store.FinishedWorkouts(c.Context(), c.user)
	if err != nil {
		return err
	}
	return c.ok(fit.ListExercises(workouts))
}

// exerciseHistory is about ?name=. Not part of the path, as names can hold any character.
func (a *API) exerciseHistory(c *call) error {
	name := strings.TrimSpace(c.URL.Query().Get("name"))
	if name == "" {
		return invalidField("name", "Say which exercise.")
	}
	workouts, err := a.store.FinishedWorkouts(c.Context(), c.user)
	if err != nil {
		return err
	}
	history := fit.HistoryOf(name, workouts)
	if history == nil {
		return store.ErrNotFound
	}
	return c.ok(history)
}
