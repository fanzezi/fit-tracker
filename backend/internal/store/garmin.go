package store

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

// GarminActivity is what someone did with an activity from Garmin. WorkoutID nil: skipped, or its workout was deleted.
type GarminActivity struct {
	ActivityID int64
	WorkoutID  *uuid.UUID
	Imported   bool // the workout was made from the activity, not linked to it
}

// GarminActivities are the ones among ids that were handled before, by their id.
func (s *Store) GarminActivities(ctx context.Context, user uuid.UUID, ids []int64) (map[int64]GarminActivity, error) {
	list, err := many(ctx, s, pgx.RowToStructByPos[GarminActivity], `SELECT "ActivityId", "WorkoutId", "Imported" FROM garmin_activities
		WHERE "UserId" = $1 AND "ActivityId" = ANY($2)`, user, ids)
	byID := make(map[int64]GarminActivity, len(list))
	for _, a := range list {
		byID[a.ActivityID] = a
	}
	return byID, err
}

// GarminWorkouts are the workouts that already belong to an activity.
func (s *Store) GarminWorkouts(ctx context.Context, user uuid.UUID) (map[uuid.UUID]bool, error) {
	ids, err := many(ctx, s, pgx.RowTo[uuid.UUID], `SELECT "WorkoutId" FROM garmin_activities
		WHERE "UserId" = $1 AND "WorkoutId" IS NOT NULL`, user)
	taken := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		taken[id] = true
	}
	return taken, err
}

// AddGarminActivity remembers what was done with an activity. When it was handled before, or the workout belongs to
// another activity, it fails with an error that IsDuplicate knows.
func (s *Store) AddGarminActivity(ctx context.Context, user uuid.UUID, a GarminActivity) error {
	_, err := s.db.Exec(ctx, `INSERT INTO garmin_activities ("UserId", "ActivityId", "WorkoutId", "Imported", "CreatedAt")
		VALUES ($1, $2, $3, $4, $5)`, user, a.ActivityID, a.WorkoutID, a.Imported, fit.Now())
	return err
}

// ForgetGarminActivity makes a skipped or linked activity new again. An imported one stays while its workout is
// there: importing it again would count it twice.
func (s *Store) ForgetGarminActivity(ctx context.Context, user uuid.UUID, id int64) error {
	return s.change(ctx, `DELETE FROM garmin_activities
		WHERE "UserId" = $1 AND "ActivityId" = $2 AND ("WorkoutId" IS NULL OR NOT "Imported")`, user, id)
}

// GarminSyncSince is the day from which new runs are imported by themselves; false when that is off.
func (s *Store) GarminSyncSince(ctx context.Context, user uuid.UUID) (fit.Date, bool, error) {
	since, err := one(ctx, s, pgx.RowTo[fit.Date], `SELECT "Since" FROM garmin_sync WHERE "UserId" = $1`, user)
	if errors.Is(err, ErrNotFound) {
		return 0, false, nil
	}
	return since, err == nil, err
}

// StartGarminSync turns it on from this day. When it already is on, it keeps its day.
func (s *Store) StartGarminSync(ctx context.Context, user uuid.UUID, since fit.Date) error {
	_, err := s.db.Exec(ctx, `INSERT INTO garmin_sync ("UserId", "Since") VALUES ($1, $2) ON CONFLICT DO NOTHING`, user, since)
	return err
}

func (s *Store) StopGarminSync(ctx context.Context, user uuid.UUID) error {
	_, err := s.db.Exec(ctx, `DELETE FROM garmin_sync WHERE "UserId" = $1`, user)
	return err
}

// GarminKey is someone's Garmin key, still encrypted. ErrNotFound: they haven't connected Garmin.
func (s *Store) GarminKey(ctx context.Context, user uuid.UUID) ([]byte, error) {
	return one(ctx, s, pgx.RowTo[[]byte], `SELECT "SealedKey" FROM garmin_keys WHERE "UserId" = $1`, user)
}

// SaveGarminKey adds or replaces it. It takes the key encrypted.
func (s *Store) SaveGarminKey(ctx context.Context, user uuid.UUID, sealed []byte) error {
	_, err := s.db.Exec(ctx, `INSERT INTO garmin_keys ("UserId", "SealedKey", "CreatedAt") VALUES ($1, $2, $3)
		ON CONFLICT ("UserId") DO UPDATE SET "SealedKey" = EXCLUDED."SealedKey", "CreatedAt" = EXCLUDED."CreatedAt"`, user, sealed, fit.Now())
	return err
}

// ForgetGarminKey also turns off importing by itself, which can't work without a key.
func (s *Store) ForgetGarminKey(ctx context.Context, user uuid.UUID) error {
	_, err := s.db.Exec(ctx, `WITH off AS (DELETE FROM garmin_sync WHERE "UserId" = $1)
		DELETE FROM garmin_keys WHERE "UserId" = $1`, user)
	return err
}
