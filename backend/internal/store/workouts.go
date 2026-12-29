package store

import (
	"context"
	"encoding/json"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

// The database keeps an exercise's numbers as JSON with these names (from the .NET version).
type (
	storedTarget struct {
		Sets            *int
		Reps            *int
		WeightKg        *fit.Num
		DurationMinutes *fit.Num
		DistanceKm      *fit.Num
	}
	storedSet struct {
		Reps            *int
		WeightKg        *fit.Num
		DurationMinutes *fit.Num
	}
)

func toJSON(v any) (string, error) {
	b, err := json.Marshal(v)
	return string(b), err
}

func setsToJSON(sets []fit.Set) (string, error) {
	stored := make([]storedSet, len(sets))
	for i, s := range sets {
		stored[i] = storedSet(s)
	}
	return toJSON(stored)
}

// ---- Workouts ----

const workoutColumns = `"Id", "UserId", "RoutineId", "ProgramDayId", "EnrollmentId", "Name", "Type", "Date", "Notes",
	"InProgress", "CurrentEntry", "CreatedAt", "UpdatedAt"`

func scanWorkout(row pgx.CollectableRow) (*fit.Workout, error) {
	w := fit.Workout{Entries: []fit.Entry{}}
	return &w, row.Scan(&w.ID, &w.UserID, &w.RoutineID, &w.ProgramDayID, &w.EnrollmentID, &w.Name, &w.Type, &w.Date, &w.Notes,
		&w.InProgress, &w.CurrentEntry, &w.CreatedAt, &w.UpdatedAt)
}

// workouts reads workouts with their exercises. where also holds the order.
func (s *Store) workouts(ctx context.Context, where string, args ...any) ([]*fit.Workout, error) {
	list, err := many(ctx, s, scanWorkout, `SELECT `+workoutColumns+` FROM workout_sessions w WHERE `+where, args...)
	if err != nil || len(list) == 0 {
		return list, err
	}

	ids := make([]uuid.UUID, len(list))
	byID := make(map[uuid.UUID]*fit.Workout, len(list))
	for i, w := range list {
		ids[i], byID[w.ID] = w.ID, w
	}
	rows, err := s.db.Query(ctx, `SELECT "SessionId", "Id", "Name", actual, sets, plan, "Dropset", "SupersetGroup"
		FROM session_entries WHERE "SessionId" = ANY($1) ORDER BY "SessionId", "Position"`, ids)
	if err != nil {
		return nil, err
	}
	var workout uuid.UUID
	var actual, sets, plan []byte
	var e fit.Entry
	_, err = pgx.ForEachRow(rows, []any{&workout, &e.ID, &e.Name, &actual, &sets, &plan, &e.Dropset, &e.SupersetGroup}, func() error {
		e.Actual, e.Sets, e.Plan = fit.Target{}, nil, fit.Target{}
		// JSON names match whatever the case, so "WeightKg" ends up in weightKg.
		for column, into := range map[*[]byte]any{&actual: &e.Actual, &sets: &e.Sets, &plan: &e.Plan} {
			if err := json.Unmarshal(*column, into); err != nil {
				return err
			}
		}
		byID[workout].Entries = append(byID[workout].Entries, e)
		return nil
	})
	return list, err
}

func (s *Store) workout(ctx context.Context, where string, args ...any) (*fit.Workout, error) {
	list, err := s.workouts(ctx, where, args...)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, ErrNotFound
	}
	return list[0], nil
}

func (s *Store) Workout(ctx context.Context, user, id uuid.UUID) (*fit.Workout, error) {
	return s.workout(ctx, `"Id" = $1 AND "UserId" = $2`, id, user)
}

// WorkoutForUpdate also makes other changes to this workout wait until the transaction ends, so two
// devices saving at once can't undo each other.
func (s *Store) WorkoutForUpdate(ctx context.Context, user, id uuid.UUID) (*fit.Workout, error) {
	return s.workout(ctx, `"Id" = $1 AND "UserId" = $2 FOR UPDATE`, id, user)
}

// OngoingWorkout is the unfinished workout, if there is one.
func (s *Store) OngoingWorkout(ctx context.Context, user uuid.UUID) (*fit.Workout, error) {
	return s.workout(ctx, `"UserId" = $1 AND "InProgress"`, user)
}

// FinishedWorkouts are all finished workouts of a user, oldest first.
func (s *Store) FinishedWorkouts(ctx context.Context, user uuid.UUID) ([]*fit.Workout, error) {
	return s.workouts(ctx, `"UserId" = $1 AND NOT "InProgress" ORDER BY "Date", "CreatedAt"`, user)
}

// WorkoutsBetween are the finished workouts from one day up to and including another, newest first.
func (s *Store) WorkoutsBetween(ctx context.Context, user uuid.UUID, from, to fit.Date) ([]*fit.Workout, error) {
	return s.workouts(ctx, `"UserId" = $1 AND NOT "InProgress" AND "Date" BETWEEN $2 AND $3
		ORDER BY "Date" DESC, "CreatedAt" DESC`, user, from, to)
}

// EarlierWorkoutsLike are the other finished workouts that share an exercise with this one, oldest first.
func (s *Store) EarlierWorkoutsLike(ctx context.Context, workout *fit.Workout) ([]*fit.Workout, error) {
	names := make([]string, len(workout.Entries))
	for i, e := range workout.Entries {
		names[i] = fit.ExerciseKey(e.Name)
	}
	return s.workouts(ctx, `"UserId" = $1 AND NOT "InProgress" AND "Id" <> $2 AND EXISTS (
			SELECT FROM session_entries e WHERE e."SessionId" = w."Id" AND lower(btrim(e."Name")) = ANY($3))
		ORDER BY "Date", "CreatedAt"`, workout.UserID, workout.ID, names)
}

// SaveWorkout adds a workout, or replaces the one with this id.
func (s *Store) SaveWorkout(ctx context.Context, w *fit.Workout) error {
	return s.InTx(ctx, func(tx *Store) error {
		if _, err := tx.db.Exec(ctx, `INSERT INTO workout_sessions (`+workoutColumns+`)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
			ON CONFLICT ("Id") DO UPDATE SET "RoutineId" = $3, "ProgramDayId" = $4, "EnrollmentId" = $5, "Name" = $6,
				"Type" = $7, "Date" = $8, "Notes" = $9, "InProgress" = $10, "CurrentEntry" = $11, "UpdatedAt" = $13`,
			w.ID, w.UserID, w.RoutineID, w.ProgramDayID, w.EnrollmentID, w.Name, w.Type, w.Date, w.Notes,
			w.InProgress, w.CurrentEntry, w.CreatedAt, w.UpdatedAt); err != nil {
			return err
		}
		if _, err := tx.db.Exec(ctx, `DELETE FROM session_entries WHERE "SessionId" = $1`, w.ID); err != nil {
			return err
		}
		batch := &pgx.Batch{}
		for i, e := range w.Entries {
			actual, err1 := toJSON(storedTarget(e.Actual))
			sets, err2 := setsToJSON(e.Sets)
			plan, err3 := toJSON(storedTarget(e.Plan))
			if err := firstError(err1, err2, err3); err != nil {
				return err
			}
			batch.Queue(`INSERT INTO session_entries ("Id", "SessionId", "Position", "Name", actual, sets, plan, "Dropset", "SupersetGroup")
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, e.ID, w.ID, i, e.Name, actual, sets, plan, e.Dropset, e.SupersetGroup)
		}
		return tx.send(ctx, batch)
	})
}

func firstError(errs ...error) error {
	for _, err := range errs {
		if err != nil {
			return err
		}
	}
	return nil
}

// send runs all queued statements in one go.
func (s *Store) send(ctx context.Context, batch *pgx.Batch) error {
	return s.db.(pgx.Tx).SendBatch(ctx, batch).Close()
}

func (s *Store) DeleteWorkout(ctx context.Context, user, id uuid.UUID) error {
	return s.change(ctx, `DELETE FROM workout_sessions WHERE "Id" = $1 AND "UserId" = $2`, id, user)
}

// ---- Routines ----

const routineColumns = `"Id", "UserId", "Name", "Type", "Notes", "CreatedAt", "UpdatedAt"`

func (s *Store) routines(ctx context.Context, where string, args ...any) ([]*fit.Routine, error) {
	list, err := many(ctx, s, func(row pgx.CollectableRow) (*fit.Routine, error) {
		r := fit.Routine{Items: []fit.RoutineItem{}}
		return &r, row.Scan(&r.ID, &r.UserID, &r.Name, &r.Type, &r.Notes, &r.CreatedAt, &r.UpdatedAt)
	}, `SELECT `+routineColumns+` FROM routines WHERE `+where, args...)
	if err != nil || len(list) == 0 {
		return list, err
	}

	ids := make([]uuid.UUID, len(list))
	byID := make(map[uuid.UUID]*fit.Routine, len(list))
	for i, r := range list {
		ids[i], byID[r.ID] = r.ID, r
	}
	rows, err := s.db.Query(ctx, `SELECT "RoutineId", "Id", "Name", target FROM routine_items
		WHERE "RoutineId" = ANY($1) ORDER BY "RoutineId", "Position"`, ids)
	if err != nil {
		return nil, err
	}
	var routine uuid.UUID
	var item fit.RoutineItem
	var target []byte
	_, err = pgx.ForEachRow(rows, []any{&routine, &item.ID, &item.Name, &target}, func() error {
		item.Target = fit.Target{}
		if err := json.Unmarshal(target, &item.Target); err != nil {
			return err
		}
		byID[routine].Items = append(byID[routine].Items, item)
		return nil
	})
	return list, err
}

// Routines are all routines of a user, oldest first.
func (s *Store) Routines(ctx context.Context, user uuid.UUID) ([]*fit.Routine, error) {
	return s.routines(ctx, `"UserId" = $1 ORDER BY "CreatedAt"`, user)
}

// RoutinesByChange are all routines of a user, the one changed last first.
func (s *Store) RoutinesByChange(ctx context.Context, user uuid.UUID) ([]*fit.Routine, error) {
	return s.routines(ctx, `"UserId" = $1 ORDER BY "UpdatedAt" DESC`, user)
}

func (s *Store) Routine(ctx context.Context, user, id uuid.UUID) (*fit.Routine, error) {
	return s.routine(ctx, `"Id" = $1 AND "UserId" = $2`, id, user)
}

// RoutineForUpdate also makes other changes to this routine wait until the transaction ends.
func (s *Store) RoutineForUpdate(ctx context.Context, user, id uuid.UUID) (*fit.Routine, error) {
	return s.routine(ctx, `"Id" = $1 AND "UserId" = $2 FOR UPDATE`, id, user)
}

func (s *Store) routine(ctx context.Context, where string, args ...any) (*fit.Routine, error) {
	list, err := s.routines(ctx, where, args...)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, ErrNotFound
	}
	return list[0], nil
}

// SaveRoutine adds a routine, or replaces the one with this id.
func (s *Store) SaveRoutine(ctx context.Context, r *fit.Routine) error {
	return s.InTx(ctx, func(tx *Store) error {
		if _, err := tx.db.Exec(ctx, `INSERT INTO routines (`+routineColumns+`) VALUES ($1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT ("Id") DO UPDATE SET "Name" = $3, "Type" = $4, "Notes" = $5, "UpdatedAt" = $7`,
			r.ID, r.UserID, r.Name, r.Type, r.Notes, r.CreatedAt, r.UpdatedAt); err != nil {
			return err
		}
		if _, err := tx.db.Exec(ctx, `DELETE FROM routine_items WHERE "RoutineId" = $1`, r.ID); err != nil {
			return err
		}
		batch := &pgx.Batch{}
		for i, item := range r.Items {
			target, err := toJSON(storedTarget(item.Target))
			if err != nil {
				return err
			}
			batch.Queue(`INSERT INTO routine_items ("Id", "RoutineId", "Position", "Name", target) VALUES ($1, $2, $3, $4, $5)`,
				item.ID, r.ID, i, item.Name, target)
		}
		return tx.send(ctx, batch)
	})
}

func (s *Store) DeleteRoutine(ctx context.Context, user, id uuid.UUID) error {
	return s.change(ctx, `DELETE FROM routines WHERE "Id" = $1 AND "UserId" = $2`, id, user)
}
