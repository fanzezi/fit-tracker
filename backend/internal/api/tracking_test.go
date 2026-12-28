package api_test

import (
	"bytes"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

// ---- Mood ----

func (b *browser) logMood(date any, score int, note any) *answer {
	b.t.Helper()
	return b.do("PUT", fmt.Sprint("/api/mood/", date), object{"score": score, "note": note})
}

func TestMood(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Mood")
	b.do("GET", "/api/mood/2025-01-10", nil).is(http.StatusNotFound)
	b.logMood("2025-01-10", 2, "Rough night").is(http.StatusCreated)
	b.logMood("2025-01-10", 4, "  Better after a run  ").is(http.StatusOK)
	b.get("/api/mood/2025-01-10").has(`["2025-01-10",4,"Better after a run"]`, "date", "score", "note")
	b.logMood("2025-01-11", 3, "   ").has(`[null]`, "note")
	b.logMood("2025-01-12", 5, nil)
	same(t, "newest first", each(b.get("/api/mood?from=2025-01-10&to=2025-01-11").list(), "date"), `["2025-01-11","2025-01-10"]`)

	other := newUser(t, "Stranger")
	other.do("GET", "/api/mood/2025-01-10", nil).is(http.StatusNotFound)
	other.do("DELETE", "/api/mood/2025-01-10", nil).is(http.StatusNotFound)
	other.logMood("2025-01-10", 1, nil).is(http.StatusCreated)

	b.do("DELETE", "/api/mood/2025-01-10", nil).is(http.StatusNoContent)
	b.do("DELETE", "/api/mood/2025-01-10", nil).is(http.StatusNotFound)
	other.get("/api/mood/2025-01-10").has(`[1]`, "score")
}

func TestBadMoods(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Bad mood")
	b.logMood("2025-02-01", 0, nil).complains("score")
	b.logMood("2025-02-01", 6, nil).complains("score")
	b.logMood("2025-02-01", 3, strings.Repeat("x", 501)).complains("note")
	b.logMood(today()+5, 3, nil).complains("date")
	b.logMood("1999-12-31", 3, nil).complains("date")
	b.logMood("2025-13-45", 3, nil).is(http.StatusBadRequest)
	b.logMood(today()+1, 5, nil).is(http.StatusCreated) // already tomorrow, east of here
	b.do("GET", "/api/mood?from=2025-03-05&to=2025-03-01", nil).is(http.StatusBadRequest)
	b.do("GET", "/api/mood?from=2023-01-01&to=2025-01-01", nil).is(http.StatusBadRequest)
}

func TestSimultaneousMoodsBecomeOneEntry(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Quick clicker")
	var wait sync.WaitGroup
	status := make([]int, 5)
	for i := range status {
		wait.Go(func() { status[i] = b.logMood("2025-06-01", i+1, nil).Status })
	}
	wait.Wait()
	for _, s := range status {
		if s != http.StatusOK && s != http.StatusCreated {
			t.Errorf("got %v", status)
		}
	}
	if n := len(b.get("/api/mood?from=2025-06-01&to=2025-06-01").list()); n != 1 {
		t.Errorf("%d entries", n)
	}
}

// ---- Goals ----

func withToday(path string) string { return path + "?today=" + today().String() }

func TestGoals(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Goals")
	goal := b.add(withToday("/api/goals"), object{"metric": "DistanceKm", "type": "Running", "target": 12.5, "endDate": today() + 30})
	goal.has(fmt.Sprintf(`["%s",12.5]`, today()), "startDate", "target")
	path := "/api/goals/" + goal.text("id")
	change := object{"metric": "Days", "target": 4}
	b.do("PUT", withToday(path), change).is(http.StatusOK)
	same(t, "changed", values(b.get(withToday("/api/goals")).list()[0], "metric", "type", "target", "endDate"), `["Days",null,4,null]`)

	other := newUser(t, "Stranger")
	same(t, "their list", other.get("/api/goals").at(), `[]`)
	other.do("PUT", path, change).is(http.StatusNotFound)
	other.do("DELETE", path, nil).is(http.StatusNotFound)
	b.do("DELETE", path, nil).is(http.StatusNoContent)
	b.do("DELETE", path, nil).is(http.StatusNotFound)
}

func TestGoalsAndLifetimeCountFinishedWorkoutsOnly(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Finisher")
	b.add("/api/goals", object{"metric": "Workouts", "target": 3})
	b.add("/api/workouts", object{"date": today(), "name": "Walk", "type": "Other", "items": []object{
		exercise("actual", "Walk", object{"distanceKm": 4, "durationMinutes": 50}),
	}})
	b.add(livePath, object{"routineId": b.add("/api/routines", pushDay()).text("id"), "today": today()})
	if done := b.get(withToday("/api/goals")).at(0, "status", "current", "value"); done != 1.0 {
		t.Errorf("counted %v", done)
	}
	b.get(withToday("/api/profile/stats")).has(`[1,4,1]`, "totalWorkouts", "totalDistanceKm", "currentStreakDays")
}

func TestBadGoals(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Bad goals")
	for _, c := range []struct {
		goal  object
		field string
	}{
		{object{"metric": "Days", "target": 8}, "target"},
		{object{"metric": "Days", "target": 2.5}, "target"},
		{object{"metric": "Workouts", "target": 0}, "target"},
		{object{"metric": "DistanceKm", "target": 1.234}, "target"},
		{object{"metric": "DistanceKm", "type": "Gym", "target": 10}, "type"},
		{object{"metric": "Days", "target": 3, "endDate": today() - 1}, "endDate"},
		{object{"metric": "Days", "target": 3, "endDate": today() + 3000}, "endDate"},
	} {
		errs := b.do("POST", withToday("/api/goals"), c.goal).complains(c.field).at("errors").(object)
		if len(errs) != 1 {
			t.Errorf("%v: %v", c.goal, errs)
		}
	}
}

func TestAnEndedGoalCanStillBeCorrected(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Late")
	id := b.add("/api/goals", object{"metric": "Days", "target": 3}).text("id")
	end := today() - 3
	change(t, `UPDATE goals SET "StartDate" = $2, "EndDate" = $3 WHERE "Id" = $1`, id, today()-20, end)
	b.do("PUT", "/api/goals/"+id, object{"metric": "Days", "target": 2, "endDate": end}).is(http.StatusOK).has(`[true,2]`, "ended", "target")
}

// ---- Challenges and achievements ----

const currentChallenge = "/api/challenges/current"

func TestAChallengeFromPickToBadge(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Challenger")
	month := today().StartOfMonth()
	empty := b.get(withToday("/api/challenges"))
	empty.has(fmt.Sprintf(`["%s",null,%v]`, month, today().Day() <= 7), "month", "current", "canChange")
	if n := len(empty.list("suggestions")); n != 6 {
		t.Errorf("%d suggestions", n)
	}
	picked := b.do("PUT", withToday(currentChallenge), object{"metric": "MoodDays", "target": 1}).is(http.StatusOK)
	same(t, "picked", picked.at("current"), fmt.Sprintf(`{"completedOn":null,"metric":"MoodDays","month":"%s","target":1,"value":0}`, month))

	b.logMood(today(), 4, nil)
	if done := b.get(withToday("/api/challenges")).at("current", "completedOn"); done != today().String() {
		t.Errorf("completed on %v", done)
	}
	badge := func() object {
		return find(t, b.get(withToday("/api/achievements")).list(), "metric", "Challenge")
	}
	key := "Challenge:" + today().Time().Format("2006-01")
	same(t, "badge", values(badge(), "key", "month", "challenge", "isNew"), fmt.Sprintf(`["%s","%s","MoodDays",true]`, key, month))
	b.do("POST", "/api/achievements/seen", object{"keys": []string{key}}).is(http.StatusNoContent)
	if badge()["isNew"] != false {
		t.Error("seen, but still new")
	}
}

func TestAChallengeIsLockedAfterTheSeventh(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Changer")
	pick := func(target int) *answer {
		return b.do("PUT", withToday(currentChallenge), object{"metric": "Workouts", "target": target})
	}
	pick(10).is(http.StatusOK)
	if fit.CanChangeChallenge(today()) {
		pick(12).is(http.StatusOK)
		b.do("DELETE", withToday(currentChallenge), nil).is(http.StatusNoContent)
		return
	}
	pick(12).is(http.StatusConflict)
	b.do("DELETE", withToday(currentChallenge), nil).is(http.StatusConflict)
	if target := b.get(withToday("/api/challenges")).at("current", "target"); target != 10.0 {
		t.Errorf("target %v", target)
	}
}

func TestBadChallenges(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Checker")
	for _, c := range []struct {
		metric string
		target float64
		want   string
	}{
		{"Workouts", 0, "Enter 1–100 workouts."},
		{"Workouts", 2.5, "Enter a whole number."},
		{"MoodDays", 40, fmt.Sprintf("Enter 1–%d days.", today().DaysInMonth())},
		{"DistanceKm", 10.555, "Use at most 2 decimals."},
	} {
		b.do("PUT", withToday(currentChallenge), object{"metric": c.metric, "target": c.target}).complains("target").contains(c.want)
	}
	b.get("/api/challenges").has(`[null]`, "current")
}

func TestAchievementsStayNewUntilSeen(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Achiever")
	b.logMood("2001-03-03", 4, nil).is(http.StatusCreated)
	mood := func() object {
		list := b.get("/api/achievements").list()
		for _, a := range list {
			if a["achievedOn"] == nil && a["isNew"] == true {
				t.Errorf("not reached, but new: %v", a)
			}
		}
		return find(t, list, "key", "MoodDays:1")
	}
	same(t, "first", values(mood(), "achievedOn", "isNew"), `["2001-03-03",true]`)
	for range 2 { // twice is fine
		b.do("POST", "/api/achievements/seen", object{"keys": []string{"MoodDays:1", "Nonsense:5"}}).is(http.StatusNoContent)
	}
	same(t, "after", values(mood(), "isNew"), `[false]`)
}

// ---- Measurements ----

func TestMeasurements(t *testing.T) {
	t.Parallel()
	const path = "/api/measurements"
	b, other := newUser(t, "Measured"), newUser(t, "Stranger")
	b.do("POST", path, object{"date": "2001-01-01", "values": object{"Weight": 72.456, "Waist": 81}}).is(http.StatusOK)
	b.do("POST", path, object{"date": "2001-01-01", "values": object{"Weight": 71}}).is(http.StatusOK) // keeps the waist
	all := b.get(path).list()
	weight := find(t, all, "kind", "Weight")
	same(t, "values", these(len(all), weight["value"], find(t, all, "kind", "Waist")["value"]), `[2,71,81]`)
	same(t, "their list", other.get(path).at(), `[]`)
	other.do("DELETE", path+"/"+weight["id"].(string), nil).is(http.StatusNotFound)
	b.do("DELETE", path+"/"+weight["id"].(string), nil).is(http.StatusNoContent)

	b.do("POST", path, object{"date": today(), "values": object{"Weight": 5, "BodyFat": 90}}).complains("values.Weight", "values.BodyFat")
	b.do("POST", path, object{"date": today(), "values": object{}}).is(http.StatusBadRequest)
	b.do("POST", path, object{"date": today() + 3, "values": object{"Weight": 70}}).is(http.StatusBadRequest)
}

// ---- Profile ----

func TestProfileDetails(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Before")
	b.do("PUT", "/api/profile", object{"displayName": "  Sam  ", "heightCm": 181.25, "birthDate": "1990-05-01", "weightUnit": "Lb", "distanceUnit": "Mi"}).is(http.StatusOK)
	b.get("/api/auth/me").has(`["Sam",181.3,"1990-05-01","Lb","Mi"]`, "displayName", "heightCm", "birthDate", "weightUnit", "distanceUnit")
	b.do("PUT", "/api/profile", object{"displayName": " ", "heightCm": 20, "birthDate": today() + 5}).complains("displayName", "heightCm", "birthDate")
}

func TestSetupAndTourAreShownOnce(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Beginner")
	b.do("POST", "/api/profile/setup-done", nil).is(http.StatusOK).has(`[true,false]`, "setupDone", "tourDone")
	id := b.get("/api/auth/me").text("id")
	first := query[time.Time](t, `SELECT "SetupDoneAt" FROM users WHERE "Id" = $1`, id)
	b.do("POST", "/api/profile/setup-done", nil).is(http.StatusOK)
	if again := query[time.Time](t, `SELECT "SetupDoneAt" FROM users WHERE "Id" = $1`, id); !again.Equal(first) {
		t.Error("the first date is not kept")
	}
	b.do("POST", "/api/profile/tour-done", nil).is(http.StatusOK)
	b.get("/api/auth/me").has(`[true,true]`, "setupDone", "tourDone")
}

func TestTheLookIsSavedOnTheAccount(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Looks")
	const path = "/api/profile/appearance"
	same(t, "at first", b.get("/api/auth/me").at("appearance"),
		`{"accent":"Default","background":"Decorated","corners":"Rounded","reduceMotion":false,"textSize":"Medium","theme":"System"}`)
	const mine = `{"accent":"Ocean","background":"Ripples","corners":"Square","reduceMotion":true,"textSize":"Large","theme":"Dark"}`
	b.send("PUT", path, "application/json", []byte(mine)).is(http.StatusOK)
	// Unknown options are refused, and nothing changes.
	b.do("PUT", path, object{"theme": "Dark", "accent": "Neon"}).is(http.StatusBadRequest)
	b.do("PUT", path, object{"theme": 2, "accent": 99}).is(http.StatusBadRequest)
	same(t, "after", b.get("/api/auth/me").at("appearance"), mine)
}

func TestPhoto(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Photo")
	const path = "/api/profile/photo"
	jpeg := []byte{0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4} // the server only looks at the first bytes
	address := b.send("PUT", path, "image/jpeg", jpeg).is(http.StatusOK).text("photoUrl")
	photo := b.get(address)
	if !bytes.Equal(photo.Body, jpeg) || photo.Header.Get("Content-Type") != "image/jpeg" || !strings.HasPrefix(address, path+"?v=") {
		t.Errorf("%s gave %v as %s", address, photo.Body, photo.Header.Get("Content-Type"))
	}
	newUser(t, "Stranger").do("GET", path, nil).is(http.StatusNotFound)
	b.do("DELETE", path, nil).is(http.StatusOK).has(`[null]`, "photoUrl")
	b.do("GET", path, nil).is(http.StatusNotFound)

	b.send("PUT", path, "image/gif", []byte("GIF8")).complains("photo")
	b.send("PUT", path, "image/png", jpeg).complains("photo") // says PNG, is a JPEG
	b.send("PUT", path, "text/html", []byte("<h")).complains("photo")
	b.send("PUT", path, "image/jpeg", append(jpeg, make([]byte, fit.PhotoMaxBytes)...)).complains("photo")
}

func TestExport(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Export")
	b.add("/api/workouts", gymWorkout("2024-02-10"))
	b.add("/api/routines", pushDay())
	b.logMood("2024-02-10", 4, nil)
	b.add("/api/goals", object{"metric": "Days", "target": 3})
	b.do("POST", "/api/measurements", object{"date": "2001-02-02", "values": object{"Chest": 100}}).is(http.StatusOK)
	export := b.get("/api/profile/export")
	if name := export.Header.Get("Content-Disposition"); !strings.Contains(name, "fittrack-export-") {
		t.Errorf("file name %q", name)
	}
	for _, part := range []string{"workouts", "routines", "mood", "goals", "measurements"} {
		if n := len(export.list(part)); n != 1 {
			t.Errorf("%d %s, expected 1", n, part)
		}
	}
	same(t, "profile", these(export.at("profile", "displayName"), export.at("profile", "photoUrl")), `["Export",null]`)
}
