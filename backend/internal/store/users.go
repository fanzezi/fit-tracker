package store

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

const userColumns = `u."Id", u."DisplayName", u."DevKey", u."PhotoUpdatedAt", u."SetupDoneAt", u."TourDoneAt",
	u."HeightCm", u."BirthDate", u."WeightUnit", u."DistanceUnit",
	u."Theme", u."Accent", u."Background", u."TextSize", u."Corners", u."ReduceMotion",
	u."CreatedAt", u."LastLoginAt"`

func scanUser(row pgx.CollectableRow) (*fit.User, error) {
	var u fit.User
	a := &u.Appearance
	return &u, row.Scan(&u.ID, &u.DisplayName, &u.DevKey, &u.PhotoUpdatedAt, &u.SetupDoneAt, &u.TourDoneAt,
		&u.HeightCm, &u.BirthDate, &u.WeightUnit, &u.DistanceUnit,
		&a.Theme, &a.Accent, &a.Background, &a.TextSize, &a.Corners, &a.ReduceMotion,
		&u.CreatedAt, &u.LastLoginAt)
}

func (s *Store) User(ctx context.Context, id uuid.UUID) (*fit.User, error) {
	return one(ctx, s, scanUser, `SELECT `+userColumns+` FROM users u WHERE u."Id" = $1`, id)
}

func (s *Store) AddUser(ctx context.Context, u *fit.User) error {
	a := u.Appearance
	_, err := s.db.Exec(ctx, `INSERT INTO users ("Id", "DisplayName", "DevKey", "WeightUnit", "DistanceUnit",
			"Theme", "Accent", "Background", "TextSize", "Corners", "ReduceMotion", "CreatedAt", "LastLoginAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
		u.ID, u.DisplayName, u.DevKey, u.WeightUnit, u.DistanceUnit,
		a.Theme, a.Accent, a.Background, a.TextSize, a.Corners, a.ReduceMotion, u.CreatedAt, u.LastLoginAt)
	return err
}

// DevUser finds the test user, or makes it.
func (s *Store) DevUser(ctx context.Context, key, name string) (*fit.User, error) {
	now := fit.Now()
	u := &fit.User{ID: fit.NewID(), DisplayName: name, DevKey: &key, Appearance: fit.DefaultAppearance(), CreatedAt: now, LastLoginAt: now}
	if err := s.AddUser(ctx, u); err != nil && !IsDuplicate(err) {
		return nil, err
	}
	return one(ctx, s, scanUser, `UPDATE users u SET "LastLoginAt" = $2 WHERE u."DevKey" = $1 RETURNING `+userColumns, key, now)
}

func (s *Store) SaveProfile(ctx context.Context, id uuid.UUID, name string, height *fit.Num, birth *fit.Date, weight fit.WeightUnit, distance fit.DistanceUnit) (*fit.User, error) {
	return one(ctx, s, scanUser, `UPDATE users u SET "DisplayName" = $2, "HeightCm" = $3, "BirthDate" = $4,
		"WeightUnit" = $5, "DistanceUnit" = $6 WHERE u."Id" = $1 RETURNING `+userColumns, id, name, height, birth, weight, distance)
}

func (s *Store) SaveAppearance(ctx context.Context, id uuid.UUID, a fit.Appearance) (*fit.User, error) {
	return one(ctx, s, scanUser, `UPDATE users u SET "Theme" = $2, "Accent" = $3, "Background" = $4,
		"TextSize" = $5, "Corners" = $6, "ReduceMotion" = $7 WHERE u."Id" = $1 RETURNING `+userColumns,
		id, a.Theme, a.Accent, a.Background, a.TextSize, a.Corners, a.ReduceMotion)
}

// SetupDone notes that the welcome setup was finished or skipped. The first time counts.
func (s *Store) SetupDone(ctx context.Context, id uuid.UUID) (*fit.User, error) {
	return one(ctx, s, scanUser, `UPDATE users u SET "SetupDoneAt" = COALESCE(u."SetupDoneAt", $2)
		WHERE u."Id" = $1 RETURNING `+userColumns, id, fit.Now())
}

// TourDone notes that the feature tour was finished or skipped. The first time counts.
func (s *Store) TourDone(ctx context.Context, id uuid.UUID) (*fit.User, error) {
	return one(ctx, s, scanUser, `UPDATE users u SET "TourDoneAt" = COALESCE(u."TourDoneAt", $2)
		WHERE u."Id" = $1 RETURNING `+userColumns, id, fit.Now())
}

// ---- Photo ----

type Photo struct {
	Data        []byte
	ContentType string
}

func (s *Store) Photo(ctx context.Context, user uuid.UUID) (Photo, error) {
	return one(ctx, s, pgx.RowToStructByPos[Photo], `SELECT "Data", "ContentType" FROM user_photos WHERE "UserId" = $1`, user)
}

func (s *Store) SavePhoto(ctx context.Context, user uuid.UUID, p Photo) (u *fit.User, err error) {
	err = s.InTx(ctx, func(tx *Store) error {
		if _, err := tx.db.Exec(ctx, `INSERT INTO user_photos ("UserId", "Data", "ContentType") VALUES ($1, $2, $3)
			ON CONFLICT ("UserId") DO UPDATE SET "Data" = $2, "ContentType" = $3`, user, p.Data, p.ContentType); err != nil {
			return err
		}
		now := fit.Now()
		u, err = tx.photoChanged(ctx, user, &now)
		return err
	})
	return u, err
}

func (s *Store) DeletePhoto(ctx context.Context, user uuid.UUID) (u *fit.User, err error) {
	err = s.InTx(ctx, func(tx *Store) error {
		if _, err := tx.db.Exec(ctx, `DELETE FROM user_photos WHERE "UserId" = $1`, user); err != nil {
			return err
		}
		u, err = tx.photoChanged(ctx, user, nil)
		return err
	})
	return u, err
}

func (s *Store) photoChanged(ctx context.Context, user uuid.UUID, at *time.Time) (*fit.User, error) {
	return one(ctx, s, scanUser, `UPDATE users u SET "PhotoUpdatedAt" = $2 WHERE u."Id" = $1 RETURNING `+userColumns, user, at)
}

// ---- Signed-in browsers ----

func (s *Store) AddSession(ctx context.Context, tokenHash []byte, user uuid.UUID, expires time.Time) error {
	// A good moment to clean up: nobody can use the expired ones any more.
	if _, err := s.db.Exec(ctx, `DELETE FROM login_sessions WHERE "ExpiresAt" < now()`); err != nil {
		return err
	}
	_, err := s.db.Exec(ctx, `INSERT INTO login_sessions ("TokenHash", "UserId", "ExpiresAt") VALUES ($1, $2, $3)`, tokenHash, user, expires)
	return err
}

// Session is who the browser with this token is signed in as, and until when.
func (s *Store) Session(ctx context.Context, tokenHash []byte) (user uuid.UUID, expires time.Time, err error) {
	err = s.db.QueryRow(ctx, `SELECT "UserId", "ExpiresAt" FROM login_sessions WHERE "TokenHash" = $1 AND "ExpiresAt" > now()`, tokenHash).
		Scan(&user, &expires)
	if err == pgx.ErrNoRows {
		err = ErrNotFound
	}
	return user, expires, err
}

func (s *Store) ExtendSession(ctx context.Context, tokenHash []byte, expires time.Time) error {
	_, err := s.db.Exec(ctx, `UPDATE login_sessions SET "ExpiresAt" = $2 WHERE "TokenHash" = $1`, tokenHash, expires)
	return err
}

func (s *Store) DeleteSession(ctx context.Context, tokenHash []byte) error {
	_, err := s.db.Exec(ctx, `DELETE FROM login_sessions WHERE "TokenHash" = $1`, tokenHash)
	return err
}

// ---- Passkeys ----

// PasskeyRequest is what the server asked a browser to sign, until the browser answers.
type PasskeyRequest struct {
	Kind     string
	Session  []byte // JSON of the passkey library
	UserID   uuid.UUID
	UserName string
}

func (s *Store) AddPasskeyRequest(ctx context.Context, tokenHash []byte, r PasskeyRequest, expires time.Time) error {
	if _, err := s.db.Exec(ctx, `DELETE FROM passkey_requests WHERE "ExpiresAt" < now()`); err != nil {
		return err
	}
	_, err := s.db.Exec(ctx, `INSERT INTO passkey_requests ("TokenHash", "Kind", "Session", "UserId", "UserName", "ExpiresAt")
		VALUES ($1, $2, $3, $4, $5, $6)`, tokenHash, r.Kind, r.Session, r.UserID, r.UserName, expires)
	return err
}

// TakePasskeyRequest returns the request and removes it in one step, so it can only be answered once.
func (s *Store) TakePasskeyRequest(ctx context.Context, tokenHash []byte, kind string) (PasskeyRequest, error) {
	return one(ctx, s, pgx.RowToStructByPos[PasskeyRequest], `DELETE FROM passkey_requests
		WHERE "TokenHash" = $1 AND "Kind" = $2 AND "ExpiresAt" > now()
		RETURNING "Kind", "Session", "UserId", "UserName"`, tokenHash, kind)
}

const passkeyColumns = `"Id", "UserId", "CredentialId", "PublicKey", "SignCount", "Transports", "Name", "IsBackedUp", "CreatedAt", "LastUsedAt"`

func (s *Store) Passkeys(ctx context.Context, user uuid.UUID) ([]fit.Passkey, error) {
	return many(ctx, s, pgx.RowToStructByPos[fit.Passkey], `SELECT `+passkeyColumns+` FROM passkeys WHERE "UserId" = $1 ORDER BY "CreatedAt"`, user)
}

func (s *Store) PasskeyByCredential(ctx context.Context, credentialID []byte) (fit.Passkey, error) {
	return one(ctx, s, pgx.RowToStructByPos[fit.Passkey], `SELECT `+passkeyColumns+` FROM passkeys WHERE "CredentialId" = $1`, credentialID)
}

func (s *Store) AddPasskey(ctx context.Context, p *fit.Passkey) error {
	_, err := s.db.Exec(ctx, `INSERT INTO passkeys (`+passkeyColumns+`) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		p.ID, p.UserID, p.CredentialID, p.PublicKey, int64(p.SignCount), p.Transports, p.Name, p.IsBackedUp, p.CreatedAt, p.LastUsedAt)
	return err
}

// PasskeyUsed notes a sign-in with this passkey and returns whose it is.
func (s *Store) PasskeyUsed(ctx context.Context, p *fit.Passkey) (u *fit.User, err error) {
	err = s.InTx(ctx, func(tx *Store) error {
		now := fit.Now()
		if err := tx.change(ctx, `UPDATE passkeys SET "SignCount" = $2, "IsBackedUp" = $3, "LastUsedAt" = $4 WHERE "Id" = $1`,
			p.ID, int64(p.SignCount), p.IsBackedUp, now); err != nil {
			return err
		}
		u, err = one(ctx, tx, scanUser, `UPDATE users u SET "LastLoginAt" = $2 WHERE u."Id" = $1 RETURNING `+userColumns, p.UserID, now)
		return err
	})
	return u, err
}

// LockUser makes other changes that also lock this user wait until the transaction ends.
func (s *Store) LockUser(ctx context.Context, user uuid.UUID) error {
	return s.change(ctx, `SELECT FROM users WHERE "Id" = $1 FOR UPDATE`, user)
}

func (s *Store) DeletePasskey(ctx context.Context, user, id uuid.UUID) error {
	return s.change(ctx, `DELETE FROM passkeys WHERE "Id" = $1 AND "UserId" = $2`, id, user)
}
