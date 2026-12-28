package store

import (
	"context"
	"embed"
	"fmt"
	"io/fs"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

const (
	baseline = "0001_baseline.sql"
	// lastDotNetMigration is the last change the .NET version made to the tables.
	lastDotNetMigration = "20261222174744_AddAppearance"
	// migrationLock keeps two servers that start together from changing the tables at the same time.
	migrationLock = 7205759403
)

// migrate runs the files in migrations/ that this database hasn't had yet, in order of name. They run in
// one transaction: when one fails, nothing has changed.
func migrate(ctx context.Context, pool *pgxpool.Pool) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, int64(migrationLock)); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
			"Name" text PRIMARY KEY, "AppliedAt" timestamptz NOT NULL DEFAULT now())`); err != nil {
			return err
		}
		files, err := fs.Glob(migrationFiles, "migrations/*.sql")
		if err != nil {
			return err
		}
		for _, file := range files {
			name := file[len("migrations/"):]
			var applied bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT FROM schema_migrations WHERE "Name" = $1)`, name).Scan(&applied); err != nil {
				return err
			}
			if applied {
				continue
			}
			if err := apply(ctx, tx, name); err != nil {
				return fmt.Errorf("migration %s: %w", name, err)
			}
			if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations ("Name") VALUES ($1)`, name); err != nil {
				return err
			}
		}
		return nil
	})
}

func apply(ctx context.Context, tx pgx.Tx, name string) error {
	if name == baseline {
		if done, err := madeByDotNet(ctx, tx); done || err != nil {
			return err
		}
	}
	sql, err := migrationFiles.ReadFile("migrations/" + name)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, string(sql))
	return err
}

// madeByDotNet tells whether the .NET version made this database, so the tables are already there.
func madeByDotNet(ctx context.Context, tx pgx.Tx) (bool, error) {
	var exists, complete bool
	if err := tx.QueryRow(ctx, `SELECT to_regclass('"__EFMigrationsHistory"') IS NOT NULL`).Scan(&exists); err != nil || !exists {
		return false, err
	}
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT FROM "__EFMigrationsHistory" WHERE "MigrationId" = $1)`, lastDotNetMigration).Scan(&complete)
	if err == nil && !complete {
		err = fmt.Errorf("this database is from an older .NET version: start the last .NET version once, so it has %s", lastDotNetMigration)
	}
	return complete, err
}
