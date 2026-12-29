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

// Programs: the library (built-in + your imports), importing a CSV, and following a program "next in line":
// the next day is always the first one you haven't logged yet.

type programDayResponse struct {
	ID        uuid.UUID         `json:"id"`
	Position  int               `json:"position"`
	DayNumber int               `json:"dayNumber"`
	Name      string            `json:"name"`
	Items     []fit.ProgramItem `json:"items"`
	Done      bool              `json:"done"` // only ever true for the program you are following
}

func toProgramDay(d fit.ProgramDay, done bool) programDayResponse {
	return programDayResponse{d.ID, d.Position, d.DayNumber, d.Name, d.Items, done}
}

func (a *API) listPrograms(c *call) error {
	list, err := a.store.Programs(c.Context(), c.user)
	if err != nil {
		return err
	}
	return c.ok(list)
}

func (a *API) program(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	program, err := a.store.Program(c.Context(), c.user, id)
	if err != nil {
		return err
	}
	enrollment, err := a.store.Enrollment(c.Context(), c.user)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return err
	}
	active := err == nil && enrollment.ProgramID == id
	done := map[uuid.UUID]bool{}
	if active {
		if done, err = a.store.CompletedDays(c.Context(), enrollment.ID); err != nil {
			return err
		}
	}

	answer := struct {
		ID            uuid.UUID            `json:"id"`
		Name          string               `json:"name"`
		BuiltIn       bool                 `json:"builtIn"`
		CanDelete     bool                 `json:"canDelete"`
		IsActive      bool                 `json:"isActive"`
		CompletedDays int                  `json:"completedDays"`
		Days          []programDayResponse `json:"days"`
	}{program.ID, program.Name, program.OwnerID == nil, program.OwnerID != nil, active, len(done), make([]programDayResponse, len(program.Days))}
	for i, d := range program.Days {
		answer.Days[i] = toProgramDay(d, done[d.ID])
	}
	return c.ok(answer)
}

// activeProgram is the program you follow, with the next day in line. 204 when you follow none.
func (a *API) activeProgram(c *call) error {
	enrollment, err := a.store.Enrollment(c.Context(), c.user)
	if errors.Is(err, store.ErrNotFound) {
		return c.noContent()
	}
	if err != nil {
		return err
	}
	program, err1 := a.store.Program(c.Context(), c.user, enrollment.ProgramID)
	done, err2 := a.store.CompletedDays(c.Context(), enrollment.ID)
	if err := errors.Join(err1, err2); err != nil {
		return err
	}
	answer := struct {
		ProgramID     uuid.UUID           `json:"programId"`
		Name          string              `json:"name"`
		StartedAt     time.Time           `json:"startedAt"`
		CompletedDays int                 `json:"completedDays"`
		TotalDays     int                 `json:"totalDays"`
		NextDay       *programDayResponse `json:"nextDay"` // null once all days are done
	}{program.ID, program.Name, enrollment.StartedAt, len(done), len(program.Days), nil}
	for _, d := range program.Days {
		if !done[d.ID] {
			next := toProgramDay(d, false)
			answer.NextDay = &next
			break
		}
	}
	return c.ok(answer)
}

func (a *API) leaveProgram(c *call) error {
	if err := a.store.LeaveProgram(c.Context(), c.user); err != nil {
		return err
	}
	return c.noContent()
}

// programDay is one day with the program it belongs to: what the workout logger needs.
func (a *API) programDay(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	program, err := a.store.ProgramOfDay(c.Context(), c.user, id)
	if err != nil {
		return err
	}
	for _, d := range program.Days {
		if d.ID == id {
			return c.ok(struct {
				ProgramID   uuid.UUID          `json:"programId"`
				ProgramName string             `json:"programName"`
				TotalDays   int                `json:"totalDays"`
				Day         programDayResponse `json:"day"`
			}{program.ID, program.Name, len(program.Days), toProgramDay(d, false)})
		}
	}
	return store.ErrNotFound
}

// importProgram gets a CSV file, read in the browser and sent as text.
func (a *API) importProgram(c *call) error {
	var form struct{ FileName, Content string }
	if err := c.read(&form); err != nil {
		return err
	}
	if strings.TrimSpace(form.Content) == "" {
		return invalidField("content", "The file is empty.")
	}
	if fit.Length(form.Content) > fit.MaxCSVLength {
		return invalidField("content", fmt.Sprintf("The file is too large (at most %d KB).", fit.MaxCSVLength/1024))
	}

	name := form.FileName[strings.LastIndexAny(form.FileName, `/\`)+1:]
	if dot := strings.LastIndex(name, "."); dot >= 0 {
		name = name[:dot]
	}
	program, problems := fit.ParseProgram(form.Content, name)
	if program == nil {
		return invalid(fit.Errors{"content": problems[:min(len(problems), 20)]})
	}
	program.ID, program.OwnerID = fit.NewID(), &c.user
	if err := a.store.AddProgram(c.Context(), program); err != nil {
		return err
	}
	summary := store.ProgramSummary{ID: program.ID, Name: program.Name, DayCount: len(program.Days)}
	for _, d := range program.Days {
		summary.ExerciseCount += len(d.Items)
	}
	return c.created("/api/programs/"+program.ID.String(), summary)
}

func (a *API) deleteProgram(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	program, err := a.store.Program(c.Context(), c.user, id)
	if err != nil {
		return err
	}
	if program.OwnerID == nil {
		return refuse(http.StatusForbidden, "Built-in programs can't be deleted.")
	}
	return c.delete(a.store.DeleteProgram)
}

// startProgram follows a program from day one, instead of the one followed before.
func (a *API) startProgram(c *call) error {
	id, err := c.id()
	if err != nil {
		return err
	}
	if _, err := a.store.Program(c.Context(), c.user, id); err != nil {
		return err
	}
	err = a.store.Enroll(c.Context(), &fit.Enrollment{ID: fit.NewID(), UserID: c.user, ProgramID: id, StartedAt: fit.Now()})
	if store.IsDuplicate(err) {
		// Two starts at the same moment: one wins, the other is told to retry.
		return refuse(http.StatusConflict, "")
	}
	if err != nil {
		return err
	}
	return a.activeProgram(c)
}
