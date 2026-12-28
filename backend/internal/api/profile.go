package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

func (a *API) saveProfile(c *call) error {
	var form struct {
		DisplayName  string
		HeightCm     *fit.Num
		BirthDate    *fit.Date
		WeightUnit   fit.WeightUnit
		DistanceUnit fit.DistanceUnit
	}
	if err := c.read(&form); err != nil {
		return err
	}
	errs := fit.Errors{}
	errs.CheckProfile(form.DisplayName, form.HeightCm, form.BirthDate, utcToday())
	if err := invalid(errs); err != nil {
		return err
	}
	if form.HeightCm != nil {
		rounded := form.HeightCm.RoundHalfUp(1)
		form.HeightCm = &rounded
	}
	return c.answerMe(a.store.SaveProfile(c.Context(), c.user, strings.TrimSpace(form.DisplayName),
		form.HeightCm, form.BirthDate, form.WeightUnit, form.DistanceUnit))
}

// saveAppearance saves the whole look at once, so nothing half-changed is kept.
func (a *API) saveAppearance(c *call) error {
	form := fit.DefaultAppearance()
	if err := c.read(&form); err != nil {
		return err
	}
	return c.answerMe(a.store.SaveAppearance(c.Context(), c.user, form))
}

func (a *API) setupDone(c *call) error { return c.answerMe(a.store.SetupDone(c.Context(), c.user)) }
func (a *API) tourDone(c *call) error  { return c.answerMe(a.store.TourDone(c.Context(), c.user)) }

// photoTypes are the pictures we accept, and how each kind of file starts.
var photoTypes = map[string]func([]byte) bool{
	"image/jpeg": func(b []byte) bool { return bytes.HasPrefix(b, []byte{0xFF, 0xD8, 0xFF}) },
	"image/png":  func(b []byte) bool { return bytes.HasPrefix(b, []byte("\x89PNG")) },
	"image/webp": func(b []byte) bool {
		return len(b) > 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP"
	},
}

// savePhoto gets the picture itself, already cropped and shrunk by the browser.
func (a *API) savePhoto(c *call) error {
	contentType, _, _ := mime.ParseMediaType(c.Header.Get("Content-Type"))
	looksRight, ok := photoTypes[contentType]
	if !ok {
		return invalidField("photo", "Use a JPEG, PNG or WebP picture.")
	}
	data, err := io.ReadAll(http.MaxBytesReader(c.w, c.Body, fit.PhotoMaxBytes))
	if tooLarge := new(http.MaxBytesError); errors.As(err, &tooLarge) {
		return invalidField("photo", fmt.Sprintf("The picture can be at most %d KB.", fit.PhotoMaxBytes/1024))
	}
	if err != nil {
		return &problem{Status: http.StatusBadRequest}
	}
	if !looksRight(data) {
		return invalidField("photo", "That file isn't the picture it says it is.")
	}
	return c.answerMe(a.store.SavePhoto(c.Context(), c.user, store.Photo{Data: data, ContentType: contentType}))
}

// photo is only ever your own. The address changes with every new photo (?v=…), so it can be cached for long.
func (a *API) photo(c *call) error {
	photo, err := a.store.Photo(c.Context(), c.user)
	if err != nil {
		return err
	}
	c.w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	c.w.Header().Set("X-Content-Type-Options", "nosniff")
	c.w.Header().Set("Content-Type", photo.ContentType)
	_, _ = c.w.Write(photo.Data)
	return nil
}

func (a *API) deletePhoto(c *call) error {
	return c.answerMe(a.store.DeletePhoto(c.Context(), c.user))
}

// lifetime is the all-time numbers. ?today= is the browser's day, for the current streak.
func (a *API) lifetime(c *call) error {
	today, err := c.localToday()
	if err != nil {
		return err
	}
	workouts, err := a.store.FinishedWorkouts(c.Context(), c.user)
	if err != nil {
		return err
	}
	return c.ok(fit.ComputeLifetime(workouts, today))
}

type exportedExercise struct {
	Name   string     `json:"name"`
	Actual fit.Target `json:"actual"`
	Sets   []fit.Set  `json:"sets"`
}

type exportedWorkout struct {
	Date      fit.Date           `json:"date"`
	Name      string             `json:"name"`
	Type      fit.RoutineType    `json:"type"`
	Notes     *string            `json:"notes"`
	Exercises []exportedExercise `json:"exercises"`
}

type exportedGoal struct {
	Metric    fit.GoalMetric   `json:"metric"`
	Type      *fit.RoutineType `json:"type"`
	Target    fit.Num          `json:"target"`
	StartDate fit.Date         `json:"startDate"`
	EndDate   *fit.Date        `json:"endDate"`
}

// export is everything a user has in FitTrack, as one JSON file ("Download my data").
func (a *API) export(c *call) error {
	ctx := c.Context()
	user, err1 := a.store.User(ctx, c.user)
	workouts, err2 := a.store.FinishedWorkouts(ctx, c.user)
	routines, err3 := a.store.Routines(ctx, c.user)
	mood, err4 := a.store.AllMoods(ctx, c.user)
	goals, err5 := a.store.Goals(ctx, c.user)
	measurements, err6 := a.store.Measurements(ctx, c.user)
	if err := errors.Join(err1, err2, err3, err4, err5, err6); err != nil {
		return err
	}

	file := struct {
		ExportedAt   time.Time         `json:"exportedAt"`
		Profile      meResponse        `json:"profile"`
		Workouts     []exportedWorkout `json:"workouts"`
		Routines     []routineDetail   `json:"routines"`
		Mood         []fit.Mood        `json:"mood"`
		Goals        []exportedGoal    `json:"goals"`
		Measurements []fit.Measurement `json:"measurements"`
	}{
		ExportedAt: fit.Now(), Profile: toMe(user), Mood: mood, Measurements: measurements,
		Workouts: []exportedWorkout{}, Routines: []routineDetail{}, Goals: []exportedGoal{},
	}
	file.Profile.PhotoURL = nil
	slices.SortStableFunc(file.Measurements, func(a, b fit.Measurement) int { return int(a.Date - b.Date) }) // oldest first
	for _, w := range workouts {
		exercises := make([]exportedExercise, len(w.Entries))
		for i, e := range w.Entries {
			exercises[i] = exportedExercise{e.Name, e.Actual, listOf(e.Sets)}
		}
		file.Workouts = append(file.Workouts, exportedWorkout{w.Date, w.Name, w.Type, w.Notes, exercises})
	}
	for _, r := range routines {
		file.Routines = append(file.Routines, toRoutineDetail(r))
	}
	for _, g := range goals {
		file.Goals = append(file.Goals, exportedGoal{g.Metric, g.Type, g.Target, g.StartDate, g.EndDate})
	}

	data, err := json.MarshalIndent(file, "", "  ")
	if err != nil {
		return err
	}
	c.w.Header().Set("Content-Type", "application/json")
	c.w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="fittrack-export-%s.json"`, utcToday()))
	_, _ = c.w.Write(data)
	return nil
}

// listOf makes sure a list becomes [] in JSON, never null.
func listOf[V any](items []V) []V {
	if items == nil {
		return []V{}
	}
	return items
}
