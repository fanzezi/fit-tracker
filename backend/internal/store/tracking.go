package store

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

// ---- Mood ----

const moodColumns = `"Date", "Score", "Note", "UpdatedAt"`

// Moods are the check-ins from one day up to and including another, newest first.
func (s *Store) Moods(ctx context.Context, user uuid.UUID, from, to fit.Date) ([]fit.Mood, error) {
	return many(ctx, s, pgx.RowToStructByPos[fit.Mood], `SELECT `+moodColumns+` FROM mood_entries
		WHERE "UserId" = $1 AND "Date" BETWEEN $2 AND $3 ORDER BY "Date" DESC`, user, from, to)
}

// AllMoods are all check-ins, oldest first.
func (s *Store) AllMoods(ctx context.Context, user uuid.UUID) ([]fit.Mood, error) {
	return many(ctx, s, pgx.RowToStructByPos[fit.Mood], `SELECT `+moodColumns+` FROM mood_entries WHERE "UserId" = $1 ORDER BY "Date"`, user)
}

func (s *Store) Mood(ctx context.Context, user uuid.UUID, date fit.Date) (fit.Mood, error) {
	return one(ctx, s, pgx.RowToStructByPos[fit.Mood], `SELECT `+moodColumns+` FROM mood_entries WHERE "UserId" = $1 AND "Date" = $2`, user, date)
}

// SaveMood sets the mood of a day. created tells whether that day had none yet.
func (s *Store) SaveMood(ctx context.Context, user uuid.UUID, m fit.Mood) (created bool, err error) {
	// xmax is 0 for a row that was just added, and set for one that was changed.
	err = s.db.QueryRow(ctx, `INSERT INTO mood_entries ("Id", "UserId", "Date", "Score", "Note", "CreatedAt", "UpdatedAt")
		VALUES ($1, $2, $3, $4, $5, $6, $6)
		ON CONFLICT ("UserId", "Date") DO UPDATE SET "Score" = $4, "Note" = $5, "UpdatedAt" = $6
		RETURNING xmax = 0`, fit.NewID(), user, m.Date, m.Score, m.Note, m.UpdatedAt).Scan(&created)
	return created, err
}

func (s *Store) DeleteMood(ctx context.Context, user uuid.UUID, date fit.Date) error {
	return s.change(ctx, `DELETE FROM mood_entries WHERE "UserId" = $1 AND "Date" = $2`, user, date)
}

// MoodDays are the days with a check-in.
func (s *Store) MoodDays(ctx context.Context, user uuid.UUID) ([]fit.Date, error) {
	return many(ctx, s, pgx.RowTo[fit.Date], `SELECT "Date" FROM mood_entries WHERE "UserId" = $1`, user)
}

// ---- Goals ----

const goalColumns = `"Id", "UserId", "Metric", "Type", "Target", "StartDate", "EndDate", "CreatedAt", "UpdatedAt"`

// Goals are all goals of a user, oldest first.
func (s *Store) Goals(ctx context.Context, user uuid.UUID) ([]*fit.Goal, error) {
	return many(ctx, s, pgx.RowToAddrOfStructByPos[fit.Goal], `SELECT `+goalColumns+` FROM goals WHERE "UserId" = $1 ORDER BY "CreatedAt"`, user)
}

// GoalForUpdate also makes other changes to this goal wait until the transaction ends.
func (s *Store) GoalForUpdate(ctx context.Context, user, id uuid.UUID) (*fit.Goal, error) {
	return one(ctx, s, pgx.RowToAddrOfStructByPos[fit.Goal], `SELECT `+goalColumns+` FROM goals WHERE "Id" = $1 AND "UserId" = $2 FOR UPDATE`, id, user)
}

// SaveGoal adds a goal, or replaces the one with this id.
func (s *Store) SaveGoal(ctx context.Context, g *fit.Goal) error {
	_, err := s.db.Exec(ctx, `INSERT INTO goals (`+goalColumns+`) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		ON CONFLICT ("Id") DO UPDATE SET "Metric" = $3, "Type" = $4, "Target" = $5, "EndDate" = $7, "UpdatedAt" = $9`,
		g.ID, g.UserID, g.Metric, g.Type, g.Target, g.StartDate, g.EndDate, g.CreatedAt, g.UpdatedAt)
	return err
}

func (s *Store) DeleteGoal(ctx context.Context, user, id uuid.UUID) error {
	return s.change(ctx, `DELETE FROM goals WHERE "Id" = $1 AND "UserId" = $2`, id, user)
}

// ---- Monthly challenges ----

const challengeColumns = `"Id", "UserId", "Month", "Metric", "Target", "CreatedAt", "UpdatedAt"`

// Challenges are all challenges of a user, newest month first.
func (s *Store) Challenges(ctx context.Context, user uuid.UUID) ([]*fit.Challenge, error) {
	return many(ctx, s, pgx.RowToAddrOfStructByPos[fit.Challenge], `SELECT `+challengeColumns+` FROM monthly_challenges
		WHERE "UserId" = $1 ORDER BY "Month" DESC`, user)
}

// Challenge is the challenge of a month (its first day).
func (s *Store) Challenge(ctx context.Context, user uuid.UUID, month fit.Date) (*fit.Challenge, error) {
	return one(ctx, s, pgx.RowToAddrOfStructByPos[fit.Challenge], `SELECT `+challengeColumns+` FROM monthly_challenges
		WHERE "UserId" = $1 AND "Month" = $2`, user, month)
}

// PickChallenge sets the challenge of a month. When there already is one, it is only replaced if replace is
// true; saved tells whether it was.
func (s *Store) PickChallenge(ctx context.Context, user uuid.UUID, month fit.Date, metric fit.ChallengeMetric, target fit.Num, replace bool) (saved bool, err error) {
	tag, err := s.db.Exec(ctx, `INSERT INTO monthly_challenges (`+challengeColumns+`) VALUES ($1, $2, $3, $4, $5, $6, $6)
		ON CONFLICT ("UserId", "Month") DO UPDATE SET "Metric" = $4, "Target" = $5, "UpdatedAt" = $6 WHERE $7`,
		fit.NewID(), user, month, metric, target, fit.Now(), replace)
	return tag.RowsAffected() > 0, err
}

func (s *Store) DeleteChallenge(ctx context.Context, user uuid.UUID, month fit.Date) error {
	return s.change(ctx, `DELETE FROM monthly_challenges WHERE "UserId" = $1 AND "Month" = $2`, user, month)
}

// ---- Achievements ----

// SeenAchievements are the keys of the achievements the user was already shown.
func (s *Store) SeenAchievements(ctx context.Context, user uuid.UUID) (map[string]bool, error) {
	keys, err := many(ctx, s, pgx.RowTo[string], `SELECT "Key" FROM achievements_seen WHERE "UserId" = $1`, user)
	seen := make(map[string]bool, len(keys))
	for _, key := range keys {
		seen[key] = true
	}
	return seen, err
}

func (s *Store) MarkAchievementsSeen(ctx context.Context, user uuid.UUID, keys []string) error {
	_, err := s.db.Exec(ctx, `INSERT INTO achievements_seen ("UserId", "Key", "SeenAt")
		SELECT $1, key, $3 FROM unnest($2::text[]) AS key ON CONFLICT DO NOTHING`, user, keys, fit.Now())
	return err
}

// ---- Body measurements ----

const measurementColumns = `"Id", "Date", "Kind", "Value"`

// Measurements are all measurements of a user, newest first.
func (s *Store) Measurements(ctx context.Context, user uuid.UUID) ([]fit.Measurement, error) {
	return many(ctx, s, pgx.RowToStructByPos[fit.Measurement], `SELECT `+measurementColumns+` FROM body_measurements
		WHERE "UserId" = $1 ORDER BY "Date" DESC, "Kind"`, user)
}

// SaveMeasurement logs a measurement. Logging a kind again on the same day replaces that day's number.
func (s *Store) SaveMeasurement(ctx context.Context, user uuid.UUID, m fit.Measurement) (fit.Measurement, error) {
	return one(ctx, s, pgx.RowToStructByPos[fit.Measurement], `INSERT INTO body_measurements ("Id", "UserId", "Date", "Kind", "Value", "CreatedAt")
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT ("UserId", "Kind", "Date") DO UPDATE SET "Value" = $5
		RETURNING `+measurementColumns, m.ID, user, m.Date, m.Kind, m.Value, fit.Now())
}

func (s *Store) DeleteMeasurement(ctx context.Context, user, id uuid.UUID) error {
	return s.change(ctx, `DELETE FROM body_measurements WHERE "Id" = $1 AND "UserId" = $2`, id, user)
}
