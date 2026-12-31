package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/fanzezi/fit-tracker/backend/internal/api"
	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
	"github.com/fanzezi/fit-tracker/backend/internal/testdb"
	"github.com/fanzezi/fit-tracker/backend/programs"
)

// These tests send real requests to the whole API, on a real test database. Almost every test signs up its
// own user, so they can run at the same time.

const origin = "http://localhost:4200"

var (
	server *httptest.Server
	db     *pgxpool.Pool // straight to the database, for what the API can't do, such as moving a start date back
	opened *store.Store
)

func TestMain(m *testing.M) {
	code, err := runTests(m)
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not start the tests:", err)
		code = 1
	}
	os.Exit(code)
}

func runTests(m *testing.M) (int, error) {
	ctx := context.Background()
	url, err := testdb.URL()
	if err != nil {
		return 0, err
	}
	if db, err = pgxpool.New(ctx, url); err != nil {
		return 0, err
	}
	defer db.Close()
	// The tests start by emptying the database, so never do that to a real one.
	if name := db.Config().ConnConfig.Database; !strings.Contains(name, "test") {
		return 0, fmt.Errorf("%q doesn't look like a test database: its name must contain \"test\"", name)
	}

	var closeStore func()
	if opened, closeStore, err = store.Open(ctx, url); err != nil {
		return 0, err
	}
	defer closeStore()
	if _, err := db.Exec(ctx, `TRUNCATE TABLE users CASCADE`); err != nil {
		return 0, err
	}
	if err := programs.AddBuiltIn(ctx, opened); err != nil {
		return 0, err
	}
	handler, err := api.New(opened, api.Config{
		DevLogin: true,
		Passkeys: api.PasskeySettings{Domain: "localhost", Name: "FitTrack", Origins: []string{origin}},
	})
	if err != nil {
		return 0, err
	}
	server = httptest.NewServer(handler)
	defer server.Close()
	return m.Run(), nil
}

// today is the real date: the API keeps ?today= within a day of it.
func today() fit.Date { return fit.DateOf(time.Now().UTC()) }

// browser sends requests and keeps cookies, like a real one.
type browser struct {
	t       *testing.T
	http    *http.Client
	address string // the API it talks to
}

func newBrowser(t *testing.T) *browser {
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return &browser{t, &http.Client{Jar: jar}, server.URL}
}

// newUser is a browser signed in to a brand-new account.
func newUser(t *testing.T, name string) *browser {
	t.Helper()
	b := newBrowser(t)
	b.signUp(name)
	return b
}

// object is a JSON object.
type object = map[string]any

type answer struct {
	t      *testing.T
	what   string
	Status int
	Header http.Header
	Body   []byte
}

func (b *browser) send(method, path, contentType string, body []byte) *answer {
	b.t.Helper()
	request, err := http.NewRequest(method, b.address+path, bytes.NewReader(body))
	if err != nil {
		b.t.Fatal(err)
	}
	if contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
	response, err := b.http.Do(request)
	if err != nil {
		b.t.Fatal(err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil {
		b.t.Fatal(err)
	}
	return &answer{b.t, method + " " + path, response.StatusCode, response.Header, data}
}

// do sends body (nil for none) as JSON.
func (b *browser) do(method, path string, body any) *answer {
	b.t.Helper()
	if body == nil {
		return b.send(method, path, "", nil)
	}
	data, err := json.Marshal(body)
	if err != nil {
		b.t.Fatal(err)
	}
	return b.send(method, path, "application/json", data)
}

func (b *browser) get(path string) *answer {
	b.t.Helper()
	return b.do("GET", path, nil).is(http.StatusOK)
}

// is checks the status.
func (a *answer) is(status int) *answer {
	a.t.Helper()
	if a.Status != status {
		a.t.Fatalf("%s: got %d, want %d: %s", a.what, a.Status, status, a.Body)
	}
	return a
}

// at reads a value from the answer: at("items", 0, "name").
func (a *answer) at(path ...any) any {
	a.t.Helper()
	var v any
	if err := json.Unmarshal(a.Body, &v); err != nil {
		a.t.Fatalf("%s: %v: %s", a.what, err, a.Body)
	}
	for _, step := range path {
		switch step := step.(type) {
		case string:
			parent, _ := v.(object)
			value, ok := parent[step]
			if !ok {
				a.t.Fatalf("%s: no %q in %s", a.what, step, a.Body)
			}
			v = value
		case int:
			list, _ := v.([]any)
			if step >= len(list) {
				a.t.Fatalf("%s: no item %d in %s", a.what, step, a.Body)
			}
			v = list[step]
		}
	}
	return v
}

func (a *answer) text(path ...any) string {
	a.t.Helper()
	s, ok := a.at(path...).(string)
	if !ok {
		a.t.Fatalf("%s: %v is not a text in %s", a.what, path, a.Body)
	}
	return s
}

// list is the answer (or a part of it) as a list of objects.
func (a *answer) list(path ...any) []object {
	a.t.Helper()
	items, ok := a.at(path...).([]any)
	if !ok {
		a.t.Fatalf("%s: %v is not a list in %s", a.what, path, a.Body)
	}
	list := make([]object, len(items))
	for i, item := range items {
		list[i], _ = item.(object)
	}
	return list
}

// has checks values: has(`["Push day",2]`, "name", "itemCount") compares those two fields.
func (a *answer) has(want string, fields ...string) *answer {
	a.t.Helper()
	item, _ := a.at().(object)
	same(a.t, a.what, values(item, fields...), want)
	return a
}

// complains checks that the request was refused because of these fields.
func (a *answer) complains(fields ...string) *answer {
	a.t.Helper()
	a.is(http.StatusBadRequest)
	errs, _ := a.at("errors").(object)
	for _, field := range fields {
		if _, ok := errs[field]; !ok {
			a.t.Errorf("%s: no complaint about %s in %s", a.what, field, a.Body)
		}
	}
	return a
}

func (a *answer) contains(text string) *answer {
	a.t.Helper()
	if !bytes.Contains(a.Body, []byte(text)) {
		a.t.Errorf("%s: no %q in %s", a.what, text, a.Body)
	}
	return a
}

func values(item object, fields ...string) []any {
	list := make([]any, len(fields))
	for i, f := range fields {
		list[i] = item[f]
	}
	return list
}

// each takes one field out of every item.
func each(items []object, field string) []any {
	list := make([]any, len(items))
	for i, item := range items {
		list[i] = item[field]
	}
	return list
}

// find returns the only item with this value.
func find(t *testing.T, items []object, field string, value any) object {
	t.Helper()
	var found []object
	for _, item := range items {
		if item[field] == value {
			found = append(found, item)
		}
	}
	if len(found) != 1 {
		t.Fatalf("%d items with %s = %v, expected 1", len(found), field, value)
	}
	return found[0]
}

// same compares a value, written as JSON, with what it should be.
func same(t *testing.T, what string, got any, want string) {
	t.Helper()
	text, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	if string(text) != want {
		t.Errorf("%s:\n got %s\nwant %s", what, text, want)
	}
}

// change runs SQL on the test database.
func change(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := db.Exec(context.Background(), sql, args...); err != nil {
		t.Fatal(err)
	}
}

func query[T any](t *testing.T, sql string, args ...any) (v T) {
	t.Helper()
	if err := db.QueryRow(context.Background(), sql, args...).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

// ---- What every request has in common ----

func TestEverythingNeedsASignedInUser(t *testing.T) {
	t.Parallel()
	b := newBrowser(t)
	for _, path := range []string{
		"auth/me", "account/passkeys", "routines", "workouts", "workouts/live", "stats", "records", "exercises", "programs",
		"mood", "goals", "challenges", "achievements", "measurements", "garmin", "garmin/activities", "profile/stats", "profile/photo", "profile/export",
	} {
		b.do("GET", "/api/"+path, nil).is(http.StatusUnauthorized)
	}
	b.do("POST", "/api/account/passkeys/options", nil).is(http.StatusUnauthorized)
	b.do("POST", "/api/routines", object{"name": "x"}).is(http.StatusUnauthorized)
}

func TestRequestsTheAPIDoesNotKnow(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Lost")
	for path, status := range map[string]int{
		"/api/nothing": 404, "/api/routines/not-an-id": 404, "/api/routines/00000000-0000-0000-0000-000000000000": 404,
	} {
		a := b.do("GET", path, nil).is(status)
		if kind := a.Header.Get("Content-Type"); kind != "application/problem+json" {
			t.Errorf("%s answers with %q", path, kind)
		}
	}
	b.do("PATCH", "/api/routines", nil).is(http.StatusMethodNotAllowed)
	b.send("POST", "/api/routines", "text/plain", []byte(`{"name":"x"}`)).is(http.StatusUnsupportedMediaType)
	for _, body := range []string{``, `null`, `{`, `[]`, `{"name":5}`} {
		b.send("POST", "/api/routines", "application/json", []byte(body)).is(http.StatusBadRequest)
	}
	big := []byte(`{"name":"` + strings.Repeat("x", 5<<20) + `"}`)
	b.send("POST", "/api/routines", "application/json", big).is(http.StatusRequestEntityTooLarge)
}
