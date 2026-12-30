package store_test

import (
	"context"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
	"github.com/fanzezi/fit-tracker/backend/internal/testdb"
)

// lastDotNetMigration is the last change the .NET version made to the tables.
const lastDotNetMigration = "20261222174744_AddAppearance"

// emptyDatabase makes a database for one test, next to the test database, and gives its address.
func emptyDatabase(t *testing.T, name string) string {
	t.Helper()
	ctx, server := context.Background(), testServer(t)
	admin, err := pgx.Connect(ctx, server.String())
	if err != nil {
		t.Fatal(err)
	}
	name = "fittrack_test_" + name
	drop := `DROP DATABASE IF EXISTS ` + name + ` WITH (FORCE)`
	for _, sql := range []string{drop, `CREATE DATABASE ` + name} {
		if _, err := admin.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() {
		if _, err := admin.Exec(ctx, drop); err != nil {
			t.Error(err)
		}
		_ = admin.Close(ctx)
	})
	server.Path = "/" + name
	return server.String()
}

// open starts the store on the database, and gives a direct connection to look inside.
func open(t *testing.T, address string) (*store.Store, *pgx.Conn) {
	t.Helper()
	s, closeStore, err := store.Open(context.Background(), address)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(closeStore)
	return s, connect(t, address)
}

func connect(t *testing.T, address string) *pgx.Conn {
	t.Helper()
	db, err := pgx.Connect(context.Background(), address)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close(context.Background()) })
	return db
}

func scan[T any](t *testing.T, db *pgx.Conn, sql string) (v T) {
	t.Helper()
	if err := db.QueryRow(context.Background(), sql).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

const applied = `SELECT string_agg("Name", ' ' ORDER BY "Name") FROM schema_migrations`

func TestANewDatabaseGetsItsTablesOnce(t *testing.T) {
	address := emptyDatabase(t, "new")
	// Two servers that start together must not get in each other's way.
	var wait sync.WaitGroup
	for range 2 {
		wait.Go(func() {
			_, closeStore, err := store.Open(context.Background(), address)
			if err != nil {
				t.Error(err)
				return
			}
			closeStore()
		})
	}
	wait.Wait()
	s, db := open(t, address)
	if got := scan[string](t, db, applied); got != "0001_baseline.sql 0002_login_sessions.sql 0003_passkey_requests.sql 0004_garmin_activities.sql 0005_garmin_sync.sql 0006_garmin_keys.sql" {
		t.Errorf("applied %s", got)
	}
	if err := s.AddUser(context.Background(), &fit.User{ID: fit.NewID(), DisplayName: "First", Appearance: fit.DefaultAppearance(), CreatedAt: fit.Now(), LastLoginAt: fit.Now()}); err != nil {
		t.Error(err)
	}
}

// asDotNetLeftIt turns a database into one the .NET version made: the same tables, its own list of changes.
func asDotNetLeftIt(t *testing.T, address, lastChange string) {
	t.Helper()
	_, closeStore, err := store.Open(context.Background(), address)
	if err != nil {
		t.Fatal(err)
	}
	closeStore()
	db := connect(t, address)
	for _, sql := range []string{
		`DROP TABLE garmin_keys, garmin_sync, garmin_activities, passkey_requests, login_sessions, schema_migrations`,
		`CREATE TABLE "__EFMigrationsHistory" ("MigrationId" varchar(150) PRIMARY KEY, "ProductVersion" varchar(32) NOT NULL)`,
		`INSERT INTO "__EFMigrationsHistory" VALUES ('` + lastChange + `', '10.0.0')`,
		`INSERT INTO users ("Id", "DisplayName", "CreatedAt", "LastLoginAt") VALUES (gen_random_uuid(), 'Already here', now(), now())`,
	} {
		if _, err := db.Exec(context.Background(), sql); err != nil {
			t.Fatal(err)
		}
	}
}

func TestADatabaseOfTheDotNetVersionKeepsItsData(t *testing.T) {
	address := emptyDatabase(t, "dotnet")
	asDotNetLeftIt(t, address, lastDotNetMigration)
	_, db := open(t, address)
	if name := scan[string](t, db, `SELECT "DisplayName" FROM users`); name != "Already here" {
		t.Errorf("got %q", name)
	}
	if n := scan[int](t, db, `SELECT count(*) FROM login_sessions`); n != 0 {
		t.Errorf("%d sessions", n)
	}
}

func TestAnOlderDotNetDatabaseIsLeftAlone(t *testing.T) {
	address := emptyDatabase(t, "older")
	asDotNetLeftIt(t, address, "20260101000000_Older")
	if _, _, err := store.Open(context.Background(), address); err == nil || !strings.Contains(err.Error(), "older .NET version") {
		t.Errorf("got %v", err)
	}
}

func testServer(t *testing.T) *url.URL {
	t.Helper()
	text, err := testdb.URL()
	if err != nil {
		t.Fatal(err)
	}
	address, err := url.Parse(text)
	if err != nil {
		t.Fatal(err)
	}
	return address
}
