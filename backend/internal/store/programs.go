package store

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

// ProgramSummary is a program in the library.
type ProgramSummary struct {
	ID            uuid.UUID `json:"id"`
	Name          string    `json:"name"`
	BuiltIn       bool      `json:"builtIn"`
	DayCount      int       `json:"dayCount"`
	ExerciseCount int       `json:"exerciseCount"`
	IsActive      bool      `json:"isActive"`
}

// Programs are the built-in programs, then the user's own imports.
func (s *Store) Programs(ctx context.Context, user uuid.UUID) ([]ProgramSummary, error) {
	return many(ctx, s, pgx.RowToStructByPos[ProgramSummary], `SELECT p."Id", p."Name", p."OwnerId" IS NULL,
			(SELECT count(*) FROM program_days d WHERE d."ProgramId" = p."Id"),
			(SELECT count(*) FROM program_days d JOIN program_items i ON i."DayId" = d."Id" WHERE d."ProgramId" = p."Id"),
			EXISTS (SELECT FROM program_enrollments e WHERE e."UserId" = $1 AND e."ProgramId" = p."Id")
		FROM programs p WHERE p."OwnerId" IS NULL OR p."OwnerId" = $1
		ORDER BY p."OwnerId" IS NOT NULL, p."Name"`, user)
}

// Program is a program the user can see, with all its days.
func (s *Store) Program(ctx context.Context, user, id uuid.UUID) (*fit.Program, error) {
	p, err := one(ctx, s, func(row pgx.CollectableRow) (*fit.Program, error) {
		var p fit.Program
		return &p, row.Scan(&p.ID, &p.OwnerID, &p.BuiltInKey, &p.Name)
	}, `SELECT "Id", "OwnerId", "BuiltInKey", "Name" FROM programs WHERE "Id" = $1 AND ("OwnerId" IS NULL OR "OwnerId" = $2)`, id, user)
	if err != nil {
		return nil, err
	}
	p.Days, err = many(ctx, s, func(row pgx.CollectableRow) (fit.ProgramDay, error) {
		d := fit.ProgramDay{Items: []fit.ProgramItem{}}
		err := row.Scan(&d.ID, &d.ProgramID, &d.Position, &d.DayNumber, &d.Name)
		return d, err
	}, `SELECT "Id", "ProgramId", "Position", "DayNumber", "Name" FROM program_days WHERE "ProgramId" = $1 ORDER BY "Position"`, id)
	if err != nil {
		return nil, err
	}

	days := make(map[uuid.UUID]*fit.ProgramDay, len(p.Days))
	for i := range p.Days {
		days[p.Days[i].ID] = &p.Days[i]
	}
	rows, err := s.db.Query(ctx, `SELECT i."DayId", i."Id", i."Name", i."Sets", i."Reps", i."DurationMinutes", i."Dropset", i."SupersetGroup"
		FROM program_items i JOIN program_days d ON d."Id" = i."DayId" WHERE d."ProgramId" = $1 ORDER BY i."DayId", i."Position"`, id)
	if err != nil {
		return nil, err
	}
	var day uuid.UUID
	var i fit.ProgramItem
	_, err = pgx.ForEachRow(rows, []any{&day, &i.ID, &i.Name, &i.Sets, &i.Reps, &i.DurationMinutes, &i.Dropset, &i.SupersetGroup}, func() error {
		days[day].Items = append(days[day].Items, i)
		return nil
	})
	return p, err
}

// ProgramOfDay is the program a day belongs to, if the user can see it.
func (s *Store) ProgramOfDay(ctx context.Context, user, day uuid.UUID) (*fit.Program, error) {
	id, err := one(ctx, s, pgx.RowTo[uuid.UUID], `SELECT "ProgramId" FROM program_days WHERE "Id" = $1`, day)
	if err != nil {
		return nil, err
	}
	return s.Program(ctx, user, id)
}

// AddProgram saves a new program. It has a built-in key, or an owner.
func (s *Store) AddProgram(ctx context.Context, p *fit.Program) error {
	return s.InTx(ctx, func(tx *Store) error {
		batch := &pgx.Batch{}
		batch.Queue(`INSERT INTO programs ("Id", "OwnerId", "BuiltInKey", "Name", "CreatedAt") VALUES ($1, $2, $3, $4, $5)`,
			p.ID, p.OwnerID, p.BuiltInKey, p.Name, fit.Now())
		for _, d := range p.Days {
			batch.Queue(`INSERT INTO program_days ("Id", "ProgramId", "Position", "DayNumber", "Name") VALUES ($1, $2, $3, $4, $5)`,
				d.ID, p.ID, d.Position, d.DayNumber, d.Name)
			for position, i := range d.Items {
				batch.Queue(`INSERT INTO program_items ("Id", "DayId", "Position", "Name", "Sets", "Reps", "DurationMinutes", "Dropset", "SupersetGroup")
					VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
					i.ID, d.ID, position, i.Name, i.Sets, i.Reps, i.DurationMinutes, i.Dropset, i.SupersetGroup)
			}
		}
		return tx.send(ctx, batch)
	})
}

func (s *Store) HasBuiltInProgram(ctx context.Context, key string) (exists bool, err error) {
	err = s.db.QueryRow(ctx, `SELECT EXISTS (SELECT FROM programs WHERE "BuiltInKey" = $1)`, key).Scan(&exists)
	return exists, err
}

func (s *Store) DeleteProgram(ctx context.Context, owner, id uuid.UUID) error {
	return s.change(ctx, `DELETE FROM programs WHERE "Id" = $1 AND "OwnerId" = $2`, id, owner)
}

// Enrollment is the user's run through the program they follow.
func (s *Store) Enrollment(ctx context.Context, user uuid.UUID) (*fit.Enrollment, error) {
	return one(ctx, s, pgx.RowToAddrOfStructByPos[fit.Enrollment], `SELECT "Id", "UserId", "ProgramId", "StartedAt"
		FROM program_enrollments WHERE "UserId" = $1`, user)
}

// Enroll starts a program from day one, instead of the one followed before.
func (s *Store) Enroll(ctx context.Context, e *fit.Enrollment) error {
	return s.InTx(ctx, func(tx *Store) error {
		if err := tx.LeaveProgram(ctx, e.UserID); err != nil {
			return err
		}
		_, err := tx.db.Exec(ctx, `INSERT INTO program_enrollments ("Id", "UserId", "ProgramId", "StartedAt") VALUES ($1, $2, $3, $4)`,
			e.ID, e.UserID, e.ProgramID, e.StartedAt)
		return err
	})
}

// LeaveProgram stops following a program. Logged workouts stay; they just stop counting towards it.
func (s *Store) LeaveProgram(ctx context.Context, user uuid.UUID) error {
	_, err := s.db.Exec(ctx, `DELETE FROM program_enrollments WHERE "UserId" = $1`, user)
	return err
}

// CompletedDays are the program days already done during this enrollment.
func (s *Store) CompletedDays(ctx context.Context, enrollment uuid.UUID) (map[uuid.UUID]bool, error) {
	days, err := many(ctx, s, pgx.RowTo[uuid.UUID], `SELECT DISTINCT "ProgramDayId" FROM workout_sessions
		WHERE "EnrollmentId" = $1 AND "ProgramDayId" IS NOT NULL AND NOT "InProgress"`, enrollment)
	done := make(map[uuid.UUID]bool, len(days))
	for _, d := range days {
		done[d] = true
	}
	return done, err
}

// ProgramsOfDays tells which program each day belongs to, and how many days those programs have.
func (s *Store) ProgramsOfDays(ctx context.Context, days []uuid.UUID) (programOf map[uuid.UUID]uuid.UUID, dayCount map[uuid.UUID]int, err error) {
	programOf, dayCount = map[uuid.UUID]uuid.UUID{}, map[uuid.UUID]int{}
	rows, err := s.db.Query(ctx, `SELECT d."Id", d."ProgramId", (SELECT count(*) FROM program_days x WHERE x."ProgramId" = d."ProgramId")
		FROM program_days d WHERE d."Id" = ANY($1)`, days)
	if err != nil {
		return nil, nil, err
	}
	var day, program uuid.UUID
	var total int
	_, err = pgx.ForEachRow(rows, []any{&day, &program, &total}, func() error {
		programOf[day], dayCount[program] = program, total
		return nil
	})
	return programOf, dayCount, err
}
