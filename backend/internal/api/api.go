// Package api is FitTrack's web API: it reads requests, asks the store and the fit package, and answers in JSON.
package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"runtime/debug"
	"strings"
	"time"

	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

// maxBody is the most a request may send. The largest is a program's CSV, written as JSON.
const maxBody = 4 << 20

// Config is what the API needs to know about where it runs.
type Config struct {
	DevLogin bool // lets anyone sign in as the test user: only for development
	Passkeys PasskeySettings

	InviteCode string // what new people need to sign up; without it only development takes new accounts

	Garmin GarminSettings
}

type API struct {
	store    *store.Store
	config   Config
	passkeys *webauthn.WebAuthn // nil when not set up
	garmin   garminClients
}

// New builds the API's handler.
func New(db *store.Store, config Config) (http.Handler, error) {
	a := &API{store: db, config: config, garmin: garminClients{byUser: map[uuid.UUID]garminClient{}}}
	if config.Passkeys.Configured() {
		var err error
		if a.passkeys, err = newPasskeys(config.Passkeys); err != nil {
			return nil, err
		}
	}

	mux := http.NewServeMux()
	open := func(pattern string, h handler) { mux.Handle(pattern, a.handle(h, false)) }
	signedIn := func(pattern string, h handler) { mux.Handle(pattern, a.handle(h, true)) }

	open("GET /api/health", func(c *call) error { return c.ok(map[string]string{"status": "ok"}) })

	open("GET /api/auth/config", a.authConfig)
	if config.DevLogin {
		open("POST /api/auth/dev-login", a.devLogin)
	}
	open("POST /api/auth/logout", a.logout)
	signedIn("GET /api/auth/me", a.me)
	open("POST /api/auth/passkeys/signup/options", a.signUpOptions)
	open("POST /api/auth/passkeys/signup", a.signUp)
	open("POST /api/auth/passkeys/login/options", a.loginOptions)
	open("POST /api/auth/passkeys/login", a.login)
	signedIn("GET /api/account/passkeys", a.listPasskeys)
	signedIn("POST /api/account/passkeys/options", a.addPasskeyOptions)
	signedIn("POST /api/account/passkeys", a.addPasskey)
	signedIn("DELETE /api/account/passkeys/{id}", a.deletePasskey)

	signedIn("PUT /api/profile", a.saveProfile)
	signedIn("PUT /api/profile/photo", a.savePhoto)
	signedIn("GET /api/profile/photo", a.photo)
	signedIn("DELETE /api/profile/photo", a.deletePhoto)
	signedIn("PUT /api/profile/appearance", a.saveAppearance)
	signedIn("POST /api/profile/setup-done", a.setupDone)
	signedIn("POST /api/profile/tour-done", a.tourDone)
	signedIn("GET /api/profile/stats", a.lifetime)
	signedIn("GET /api/profile/export", a.export)

	signedIn("GET /api/routines", a.listRoutines)
	signedIn("POST /api/routines", a.addRoutine)
	signedIn("GET /api/routines/{id}", a.routine)
	signedIn("PUT /api/routines/{id}", a.changeRoutine)
	signedIn("DELETE /api/routines/{id}", a.deleteRoutine)

	signedIn("GET /api/workouts", a.listWorkouts)
	signedIn("POST /api/workouts", a.addWorkout)
	signedIn("GET /api/workouts/{id}", a.workout)
	signedIn("PUT /api/workouts/{id}", a.changeWorkout)
	signedIn("DELETE /api/workouts/{id}", a.deleteWorkout)
	signedIn("GET /api/workouts/{id}/impact", a.impact)
	signedIn("GET /api/stats", a.stats)
	signedIn("GET /api/records", a.records)
	signedIn("GET /api/exercises", a.listExercises)
	signedIn("GET /api/exercises/history", a.exerciseHistory)

	signedIn("GET /api/workouts/live", a.ongoing)
	signedIn("POST /api/workouts/live", a.startFocus)
	signedIn("GET /api/workouts/{id}/focus", a.focus)
	signedIn("PUT /api/workouts/{id}/focus", a.saveFocus)
	signedIn("POST /api/workouts/{id}/finish", a.finishFocus)

	signedIn("GET /api/programs", a.listPrograms)
	signedIn("POST /api/programs/import", a.importProgram)
	signedIn("GET /api/programs/active", a.activeProgram)
	signedIn("DELETE /api/programs/active", a.leaveProgram)
	signedIn("GET /api/programs/{id}", a.program)
	signedIn("DELETE /api/programs/{id}", a.deleteProgram)
	signedIn("POST /api/programs/{id}/start", a.startProgram)
	signedIn("GET /api/programs/days/{id}", a.programDay)

	signedIn("GET /api/mood", a.listMoods)
	signedIn("GET /api/mood/{date}", a.mood)
	signedIn("PUT /api/mood/{date}", a.saveMood)
	signedIn("DELETE /api/mood/{date}", a.deleteMood)

	signedIn("GET /api/goals", a.listGoals)
	signedIn("POST /api/goals", a.addGoal)
	signedIn("PUT /api/goals/{id}", a.changeGoal)
	signedIn("DELETE /api/goals/{id}", a.deleteGoal)

	signedIn("GET /api/challenges", a.challenges)
	signedIn("PUT /api/challenges/current", a.pickChallenge)
	signedIn("DELETE /api/challenges/current", a.dropChallenge)

	signedIn("GET /api/achievements", a.achievements)
	signedIn("POST /api/achievements/seen", a.achievementsSeen)

	signedIn("GET /api/garmin", a.garminStatus)
	signedIn("PUT /api/garmin/key", a.connectGarmin)
	signedIn("DELETE /api/garmin/key", a.disconnectGarmin)
	signedIn("PUT /api/garmin/sync", a.forGarmin(a.setGarminSync))
	signedIn("POST /api/garmin/sync", a.syncGarmin)
	signedIn("GET /api/garmin/activities", a.forGarmin(a.garminActivities))
	signedIn("POST /api/garmin/activities/{id}/import", a.forGarmin(a.importGarmin))
	signedIn("POST /api/garmin/activities/{id}/link", a.linkGarmin)
	signedIn("PUT /api/garmin/activities/{id}/skip", a.skipGarmin)
	signedIn("DELETE /api/garmin/activities/{id}", a.forgetGarmin)

	signedIn("GET /api/measurements", a.listMeasurements)
	signedIn("POST /api/measurements", a.addMeasurements)
	signedIn("DELETE /api/measurements/{id}", a.deleteMeasurement)

	return withoutTrailingSlash(jsonErrors(mux)), nil
}

// call is one request being answered.
type call struct {
	w http.ResponseWriter
	*http.Request
	user uuid.UUID // who is signed in, on the routes that need it
}

// handler answers a request. An error it returns becomes the answer: a problem as it is, store.ErrNotFound
// as 404, and anything else as 500 (with the details only in the log).
type handler func(*call) error

func (a *API) handle(h handler, needsUser bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c := &call{w: w, Request: r}
		w.Header().Set("Cache-Control", "no-store") // personal data doesn't belong in a cache
		defer func() {
			if p := recover(); p != nil {
				c.fail(fmt.Errorf("panic: %v\n%s", p, debug.Stack()))
			}
		}()

		var err error
		if needsUser {
			c.user, err = a.signedInUser(c)
		}
		if err == nil {
			err = h(c)
		}
		if err != nil {
			c.fail(err)
		}
	})
}

func (c *call) fail(err error) {
	var p *problem
	switch {
	case errors.As(err, &p):
	case errors.Is(err, store.ErrNotFound):
		p = &problem{Status: http.StatusNotFound}
	case c.Context().Err() != nil:
		return // the browser went away
	default:
		slog.Error("request failed", "method", c.Method, "path", c.URL.Path, "error", err)
		p = &problem{Status: http.StatusInternalServerError, Title: "An error occurred while processing your request."}
	}
	p.write(c.w)
}

// ---- Answers ----

func (c *call) json(status int, body any) error {
	data, err := json.Marshal(body)
	if err != nil {
		return err
	}
	c.w.Header().Set("Content-Type", "application/json; charset=utf-8")
	c.w.WriteHeader(status)
	_, _ = c.w.Write(data)
	return nil
}

func (c *call) ok(body any) error { return c.json(http.StatusOK, body) }

func (c *call) created(location string, body any) error {
	c.w.Header().Set("Location", location)
	return c.json(http.StatusCreated, body)
}

func (c *call) noContent() error {
	c.w.WriteHeader(http.StatusNoContent)
	return nil
}

// problem is an answer that something is wrong, in the standard format for that (RFC 9457).
type problem struct {
	Title     string     `json:"title"`
	Status    int        `json:"status"`
	Detail    string     `json:"detail,omitempty"`
	Errors    fit.Errors `json:"errors,omitempty"`    // per field of a form
	WorkoutID *uuid.UUID `json:"workoutId,omitempty"` // the workout that is in the way
}

func (p *problem) Error() string { return fmt.Sprintf("%d %s %s", p.Status, p.Title, p.Detail) }

func (p *problem) write(w http.ResponseWriter) {
	if p.Title == "" {
		p.Title = http.StatusText(p.Status)
	}
	data, _ := json.Marshal(p)
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(p.Status)
	_, _ = w.Write(data)
}

func refuse(status int, detail string) error { return &problem{Status: status, Detail: detail} }

// invalid refuses a form. With no errors it is nil, so handlers can write: if err := invalid(errs); err != nil.
func invalid(errs fit.Errors) error {
	if len(errs) == 0 {
		return nil
	}
	return &problem{Status: http.StatusBadRequest, Title: "One or more validation errors occurred.", Errors: errs}
}

func invalidField(field, message string) error { return invalid(fit.Errors{field: {message}}) }

// ---- Reading requests ----

// read fills v from the JSON the browser sent.
func (c *call) read(v any) error {
	// Other sites can't send this content type without permission, which protects against forged requests.
	if kind, _, err := mime.ParseMediaType(c.Header.Get("Content-Type")); err != nil || kind != "application/json" {
		return &problem{Status: http.StatusUnsupportedMediaType}
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.w, c.Body, maxBody))
	if tooLarge := new(http.MaxBytesError); errors.As(err, &tooLarge) {
		return &problem{Status: http.StatusRequestEntityTooLarge}
	}
	if err != nil {
		return &problem{Status: http.StatusBadRequest}
	}
	if strings.TrimSpace(string(body)) == "null" || json.Unmarshal(body, v) != nil {
		return &problem{Status: http.StatusBadRequest}
	}
	return nil
}

// id is the id in the address. Something that isn't an id is simply not found.
func (c *call) id() (uuid.UUID, error) {
	id, err := uuid.Parse(c.PathValue("id"))
	if err != nil {
		return id, store.ErrNotFound
	}
	return id, nil
}

// queryDate reads a day such as ?from=2026-12-01. It is nil when left out.
func (c *call) queryDate(name string) (*fit.Date, error) {
	query := c.URL.Query()
	if !query.Has(name) {
		return nil, nil
	}
	d, err := fit.ParseDate(query.Get(name))
	if err != nil {
		return nil, &problem{Status: http.StatusBadRequest}
	}
	return &d, nil
}

// localToday is the browser's day, from ?today=.
func (c *call) localToday() (fit.Date, error) {
	today, err := c.queryDate("today")
	return fit.LocalToday(today, utcToday()), err
}

func utcToday() fit.Date { return fit.DateOf(time.Now().UTC()) }

// optional trims a text; an empty one becomes nil.
func optional(s string) *string {
	if s = strings.TrimSpace(s); s == "" {
		return nil
	}
	return &s
}

// ---- Around all routes ----

func withoutTrailingSlash(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if path := strings.TrimRight(r.URL.Path, "/"); path != r.URL.Path && path != "" {
			r = r.Clone(r.Context())
			r.URL.Path = path
			r.URL.RawPath = ""
		}
		next.ServeHTTP(w, r)
	})
}

// jsonErrors answers unknown addresses and methods with a problem, like all other errors.
func jsonErrors(mux *http.ServeMux) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h, pattern := mux.Handler(r)
		if pattern != "" {
			mux.ServeHTTP(w, r)
			return
		}
		catch := &statusOnly{header: http.Header{}}
		h.ServeHTTP(catch, r)
		if allow := catch.header.Get("Allow"); allow != "" {
			w.Header().Set("Allow", allow)
		}
		(&problem{Status: catch.status}).write(w)
	})
}

type statusOnly struct {
	header http.Header
	status int
}

func (s *statusOnly) Header() http.Header         { return s.header }
func (s *statusOnly) WriteHeader(status int)      { s.status = status }
func (s *statusOnly) Write(b []byte) (int, error) { return len(b), nil }
