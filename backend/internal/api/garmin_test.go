package api_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/api"
	"github.com/fanzezi/fit-tracker/backend/internal/secret"
)

// garminHas is a pretend Garmin with these activities, newest first, for whatever key.
func garminHas(t *testing.T, activities ...object) string {
	t.Helper()
	return garminWith(t, func(string) []object { return append([]object{}, activities...) })
}

// garminWith is a pretend Garmin that finds the activities by key. It refuses keys that have none (nil).
func garminWith(t *testing.T, of func(key string) []object) string {
	t.Helper()
	pretend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The token of a key is the key itself, so each request shows whose it is.
		_, key, _ := strings.Cut(r.Header.Get("Authorization"), " ")
		activities := of(key)
		if activities == nil {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Method == http.MethodPost {
			_, _ = w.Write([]byte(key))
			return
		}
		query := r.URL.Query()
		list := []object{}
		for _, a := range activities {
			day := a["startTimeLocal"].(string)[:10]
			if from := query.Get("startDate"); from == "" || (from <= day && day <= query.Get("endDate")) {
				list = append(list, a)
			}
		}
		start, _ := strconv.Atoi(query.Get("start"))
		limit, _ := strconv.Atoi(query.Get("limit"))
		list = list[min(start, len(list)):]
		_ = json.NewEncoder(w).Encode(list[:min(limit, len(list))])
	}))
	t.Cleanup(pretend.Close)
	return pretend.URL
}

func garminActivity(id int, day, kind string, meters, seconds float64) object {
	return object{"activityId": id, "activityName": "My " + kind, "startTimeLocal": day + " 17:01:18",
		"activityType": object{"typeKey": kind}, "distance": meters, "duration": seconds}
}

func garminBox(t *testing.T, fill byte) *secret.Box {
	t.Helper()
	box, err := secret.New(base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{fill}, secret.KeySize)))
	if err != nil {
		t.Fatal(err)
	}
	return box
}

// useGarmin gives the browser an API with this Garmin. Its session still works: cookies ignore the port.
func (b *browser) useGarmin(address string) { b.t.Helper(); b.useGarminAnd(address, garminBox(b.t, 1)) }

func (b *browser) useGarminAnd(address string, box *secret.Box) {
	b.t.Helper()
	handler, err := api.New(opened, api.Config{Garmin: api.GarminSettings{Address: address, Box: box}})
	if err != nil {
		b.t.Fatal(err)
	}
	connected := httptest.NewServer(handler)
	b.t.Cleanup(connected.Close)
	b.address = connected.URL
}

func (b *browser) connect(key string) {
	b.t.Helper()
	b.do("PUT", "/api/garmin/key", object{"key": key}).is(http.StatusNoContent)
}

func newGarminUser(t *testing.T, name string, activities ...object) *browser {
	t.Helper()
	b := newUser(t, name)
	b.useGarmin(garminHas(t, activities...))
	b.connect("my-garmin-key")
	return b
}

const garminPath = "/api/garmin/activities"

func TestGarminImport(t *testing.T) {
	t.Parallel()
	b := newGarminUser(t, "Runner", garminActivity(7, "2026-10-19", "running", 1782.4, 790.93))
	b.get("/api/garmin").has(`[true]`, "enabled")
	list := b.get(garminPath)
	same(t, "new", values(list.list("activities")[0], "id", "date", "name", "kind", "type", "distanceKm", "durationMinutes", "status", "canImport", "sameDay"),
		`["7","2026-10-19","My running","Running","Running",1.78,13.1822,"new",true,[]]`)
	same(t, "next", list.at("next"), `null`)

	workout := b.do("POST", garminPath+"/7/import", object{"date": "2026-10-19"}).is(http.StatusOK).has(`["imported"]`, "status").text("workoutId")
	saved := b.get("/api/workouts/"+workout).has(`["2026-10-19","My running","Running",false,false]`, "date", "name", "type", "perSet", "inProgress")
	same(t, "exercise", these(saved.at("items", 0, "name"), saved.at("items", 0, "actual", "distanceKm"), saved.at("items", 0, "actual", "durationMinutes")),
		`["Running",1.78,13.1822]`)
	b.get("/api/stats?today=2026-12-30").contains(`"totalWorkouts":1,`)

	// Never twice, and it can't be undone while the workout is there.
	b.do("POST", garminPath+"/7/import", object{"date": "2026-10-19"}).is(http.StatusConflict)
	b.do("DELETE", garminPath+"/7", nil).is(http.StatusNotFound)
	b.get("/api/stats?today=2026-12-30").contains(`"totalWorkouts":1,`)
	same(t, "imported", these(b.get(garminPath).at("activities", 0, "status"), b.get(garminPath).at("activities", 0, "workoutId")), `["imported","`+workout+`"]`)

	// Deleting the workout doesn't bring it back as new, but you can still change your mind.
	b.do("DELETE", "/api/workouts/"+workout, nil).is(http.StatusNoContent)
	same(t, "after deleting", b.get(garminPath).at("activities", 0, "status"), `"skipped"`)
	b.do("DELETE", garminPath+"/7", nil).is(http.StatusNoContent)
	b.do("POST", garminPath+"/7/import", object{"date": "2026-10-19"}).is(http.StatusOK)
}

func TestGarminLinkAndSkip(t *testing.T) {
	t.Parallel()
	b := newGarminUser(t, "Linker",
		garminActivity(3, "2026-12-02", "strength_training", 0, 2700),
		garminActivity(2, "2026-12-02", "walking", 3900, 2844),
		garminActivity(1, "2026-12-01", "running", 5000, 1800))
	logged := b.add("/api/workouts", gymWorkout("2026-12-02")).text("id")
	before := b.get("/api/workouts/" + logged).Body

	list := b.get(garminPath).list("activities")
	same(t, "can import", each(list, "canImport"), `[false,true,true]`)
	same(t, "same day", list[0]["sameDay"], `[{"id":"`+logged+`","name":"Push day"}]`)
	same(t, "another day", list[2]["sameDay"], `[]`)
	b.do("POST", garminPath+"/3/import", object{"date": "2026-12-02"}).is(http.StatusConflict)

	b.do("POST", garminPath+"/3/link", object{"workoutId": logged}).is(http.StatusOK).has(`["linked"]`, "status")
	if after := b.get("/api/workouts/" + logged).Body; string(after) != string(before) {
		t.Errorf("linking changed the workout:\n%s\n%s", before, after)
	}
	b.do("PUT", garminPath+"/1/skip", nil).is(http.StatusOK).has(`["skipped",null]`, "status", "workoutId")
	list = b.get(garminPath).list("activities")
	same(t, "status", each(list, "status"), `["linked","new","skipped"]`)
	same(t, "the workout it is", list[0]["sameDay"], `[{"id":"`+logged+`","name":"Push day"}]`)
	same(t, "the workout is taken", list[1]["sameDay"], `[]`)
	b.do("POST", garminPath+"/2/link", object{"workoutId": logged}).is(http.StatusConflict)

	b.do("DELETE", garminPath+"/3", nil).is(http.StatusNoContent)
	b.do("DELETE", garminPath+"/1", nil).is(http.StatusNoContent)
	b.get("/api/workouts/" + logged) // unlinking keeps it
	same(t, "all new", each(b.get(garminPath).list("activities"), "status"), `["new","new","new"]`)
}

func TestGarminPages(t *testing.T) {
	t.Parallel()
	var all []object
	for i := 45; i > 0; i-- {
		all = append(all, garminActivity(i, "2026-05-01", "running", 5000, 1800))
	}
	b := newGarminUser(t, "Many runs", all...)
	for _, page := range []struct {
		skip, first, next string
		count             int
	}{{"", `"45"`, `20`, 20}, {"?skip=20", `"25"`, `40`, 20}, {"?skip=40", `"5"`, `null`, 5}} {
		a := b.get(garminPath + page.skip)
		same(t, "first"+page.skip, a.at("activities", 0, "id"), page.first)
		same(t, "next"+page.skip, a.at("next"), page.next)
		if n := len(a.list("activities")); n != page.count {
			t.Errorf("%s: %d activities", page.skip, n)
		}
	}
	for _, skip := range []string{"-1", "x", "99999999"} {
		b.do("GET", garminPath+"?skip="+skip, nil).is(http.StatusBadRequest)
	}
}

func TestGarminKeysArePersonal(t *testing.T) {
	t.Parallel()
	anna, bo, none := newUser(t, "Anna"), newUser(t, "Bo"), newUser(t, "Not connected")
	pretend := garminWith(t, func(key string) []object {
		return map[string][]object{
			"key-of-anna": {garminActivity(1, "2026-12-01", "running", 5000, 1800)},
			"key-of-bo":   {garminActivity(2, "2026-12-02", "running", 9000, 3600)},
		}[key]
	})
	for _, b := range []*browser{anna, bo, none} {
		b.useGarmin(pretend)
	}
	anna.connect(" key-of-anna\n") // as pasted
	bo.connect("key-of-bo")
	same(t, "anna", each(anna.get(garminPath).list("activities"), "id"), `["1"]`)
	same(t, "bo", each(bo.get(garminPath).list("activities"), "id"), `["2"]`)
	bo.do("POST", garminPath+"/1/import", object{"date": "2026-12-01"}).is(http.StatusNotFound)
	theirs := anna.add("/api/workouts", gymWorkout("2026-12-02")).text("id")
	bo.do("POST", garminPath+"/2/link", object{"workoutId": theirs}).is(http.StatusNotFound)

	none.get("/api/garmin").has(`[true,false,false]`, "enabled", "connected", "automatic")
	none.do("GET", garminPath, nil).is(http.StatusConflict)
	none.do("POST", garminPath+"/1/import", object{"date": "2026-12-01"}).is(http.StatusConflict)
	none.do("PUT", "/api/garmin/sync", object{"automatic": true}).is(http.StatusConflict)

	// Disconnecting deletes only your own key, and works at once.
	anna.do("DELETE", "/api/garmin/key", nil).is(http.StatusNoContent)
	anna.get("/api/garmin").has(`[true,false,false]`, "enabled", "connected", "automatic")
	anna.do("GET", garminPath, nil).is(http.StatusConflict)
	bo.get(garminPath)

	// Nobody signed in: nothing.
	stranger := newBrowser(t)
	stranger.useGarmin(pretend)
	stranger.do("GET", "/api/garmin", nil).is(http.StatusUnauthorized)
	stranger.do("PUT", "/api/garmin/key", object{"key": "key-of-anna"}).is(http.StatusUnauthorized)
	stranger.do("DELETE", "/api/garmin/key", nil).is(http.StatusUnauthorized)
}

func TestGarminKeyStaysSecret(t *testing.T) {
	t.Parallel()
	const key = "a-very-secret-garmin-key"
	ctx := context.Background()
	b, other := newGarminUser(t, "Owner of the key"), newGarminUser(t, "Curious")
	b.connect(key)
	id := func(b *browser) uuid.UUID { return uuid.MustParse(b.get("/api/auth/me").text("id")) }

	// The database only has it encrypted, and no answer has it.
	sealed, err := opened.GarminKey(ctx, id(b))
	if err != nil || bytes.Contains(sealed, []byte(key)) {
		t.Fatalf("stored as %q, %v", sealed, err)
	}
	for _, path := range []string{"/api/garmin", garminPath, "/api/auth/me", "/api/profile/export"} {
		if a := b.do("GET", path, nil); strings.Contains(string(a.Body), key) {
			t.Errorf("%s shows the key", path)
		}
	}

	// Copied to another account in the database, it is useless.
	if err := opened.SaveGarminKey(ctx, id(other), sealed); err != nil {
		t.Fatal(err)
	}
	other.get("/api/garmin").has(`[true,false]`, "enabled", "connected")
	other.do("GET", garminPath, nil).is(http.StatusConflict)

	// So it is without the encryption key: then you connect again.
	b.useGarminAnd(garminHas(t), garminBox(t, 2))
	b.get("/api/garmin").has(`[true,false]`, "enabled", "connected")
	b.do("POST", "/api/garmin/sync", nil).is(http.StatusOK)
	b.useGarminAnd(garminHas(t), nil)
	b.get("/api/garmin").has(`[false,false]`, "enabled", "connected")
	b.do("PUT", "/api/garmin/key", object{"key": key}).is(http.StatusNotFound)
}

func TestGarminKeyIsTriedFirst(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Typo")
	b.useGarmin(garminWith(t, func(key string) []object {
		if key == "good" {
			return []object{}
		}
		return nil
	}))
	for _, key := range []string{"", "  ", "wrong", "good\nX-Other: 1", "gööd", strings.Repeat("x", 5000)} {
		if a := b.do("PUT", "/api/garmin/key", object{"key": key}).is(http.StatusBadRequest); key == "wrong" && strings.Contains(string(a.Body), key) {
			t.Errorf("the answer repeats the key: %s", a.Body)
		}
	}
	b.get("/api/garmin").has(`[false]`, "connected")
	b.connect("good")
	b.do("PUT", "/api/garmin/key", object{"key": "wrong"}).is(http.StatusBadRequest)
	b.get("/api/garmin").has(`[true]`, "connected") // the old one still works
}

func TestGarminProblems(t *testing.T) {
	t.Parallel()
	b := newGarminUser(t, "Expired")
	for status, want := range map[int]int{401: 502, 429: 503, 500: 502} {
		broken := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(status) }))
		t.Cleanup(broken.Close)
		b.useGarmin(broken.URL)
		if a := b.do("GET", garminPath, nil).is(want); a.text("detail") == "" || strings.Contains(string(a.Body), "my-garmin-key") {
			t.Errorf("%d: %s", status, a.Body)
		}
	}
	b.useGarmin(garminHas(t))
	b.do("POST", garminPath+"/1/import", object{"date": "2026-12-01"}).is(http.StatusNotFound)
	b.do("POST", garminPath+"/x/import", object{"date": "2026-12-01"}).is(http.StatusNotFound)
	same(t, "none", b.get(garminPath).at("activities"), `[]`)
}

func TestGarminSync(t *testing.T) {
	t.Parallel()
	const sync = "/api/garmin/sync?today=2026-12-30"
	b := newGarminUser(t, "Automatic",
		garminActivity(6, "2026-12-30", "trail_running", 8000, 3000),
		garminActivity(5, "2026-12-30", "running", 5000, 1800),
		garminActivity(4, "2026-12-30", "walking", 3000, 1800),
		garminActivity(3, "2026-12-29", "running", 5000, 1800))
	synced := func(want string) []object {
		t.Helper()
		a := b.do("POST", sync, nil).is(http.StatusOK)
		names := []string{}
		for _, w := range a.list("imported") {
			names = append(names, w["name"].(string))
		}
		same(t, "synced", these(names, a.at("waiting"), a.at("refused")), want)
		return a.list("imported")
	}

	// Off until you turn it on, and then only from that day.
	synced(`[[],0,false]`)
	b.get("/api/garmin").has(`[true,false]`, "enabled", "automatic")
	b.do("PUT", sync, object{"automatic": true}).is(http.StatusNoContent)
	b.get("/api/garmin").has(`[true,true]`, "enabled", "automatic")
	made := synced(`[["My trail_running","My running"],0,false]`)
	same(t, "status", each(b.get(garminPath).list("activities"), "status"), `["imported","imported","new","new"]`)

	// Not twice, and not again after you delete it.
	synced(`[[],0,false]`)
	b.do("DELETE", "/api/workouts/"+made[0]["id"].(string), nil).is(http.StatusNoContent)
	synced(`[[],0,false]`)

	b.do("PUT", sync, object{"automatic": false}).is(http.StatusNoContent)
	b.get("/api/garmin").has(`[true,false]`, "enabled", "automatic")
}

func TestGarminSyncAsksAboutADayWithAWorkout(t *testing.T) {
	t.Parallel()
	const sync = "/api/garmin/sync?today=2026-12-30"
	b := newGarminUser(t, "Careful", garminActivity(1, "2026-12-30", "running", 5000, 1800))
	b.add("/api/workouts", gymWorkout("2026-12-30"))
	b.do("PUT", sync, object{"automatic": true}).is(http.StatusNoContent)
	b.do("POST", sync, nil).is(http.StatusOK).has(`[[],1,false]`, "imported", "waiting", "refused")
	same(t, "status", b.get(garminPath).at("activities", 0, "status"), `"new"`)
	b.do("PUT", garminPath+"/1/skip", nil).is(http.StatusOK)
	b.do("POST", sync, nil).is(http.StatusOK).has(`[[],0,false]`, "imported", "waiting", "refused")

	// A key that ended says so, instead of quietly importing nothing.
	expired := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(401) }))
	t.Cleanup(expired.Close)
	b.useGarmin(expired.URL)
	b.do("POST", sync, nil).is(http.StatusOK).has(`[[],0,true]`, "imported", "waiting", "refused")

	// Disconnecting also turns it off.
	b.useGarmin(garminHas(t))
	b.do("DELETE", "/api/garmin/key", nil).is(http.StatusNoContent)
	b.do("POST", sync, nil).is(http.StatusOK).has(`[[],0,false]`, "imported", "waiting", "refused")
	b.connect("a-new-key")
	b.get("/api/garmin").has(`[true,false]`, "connected", "automatic")
}
