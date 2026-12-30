package api_test

import (
	"net/http"
	"net/url"
	"strings"
	"testing"
)

// Bodies the tests send. Every test changes its own copy.

func exercise(key, name string, numbers object) object { return object{"name": name, key: numbers} }

func pushDay() object {
	return object{"name": "Push day", "type": "Gym", "notes": "Chest, shoulders, triceps", "items": []object{
		exercise("target", "Bench press", object{"sets": 4, "reps": 8, "weightKg": 60}),
		exercise("target", "Overhead press", object{"sets": 3, "reps": 10}),
	}}
}

func gymWorkout(date string) object {
	return object{"date": date, "name": "Push day", "type": "Gym", "notes": "Felt strong", "items": []object{
		exercise("actual", "Bench press", object{"sets": 4, "reps": 8, "weightKg": 62.5}),
		exercise("actual", "Push-ups", object{"sets": 3, "reps": 15}),
	}}
}

// with returns the body with other values for some fields.
func with(body object, changes object) object {
	for k, v := range changes {
		body[k] = v
	}
	return body
}

func (b *browser) add(path string, body object) *answer {
	b.t.Helper()
	return b.do("POST", path, body).is(http.StatusCreated)
}

func names(items []object) []any { return each(items, "name") }

// ---- Routines ----

func TestRoutines(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Routines")
	created := b.add("/api/routines", pushDay()).contains(`"type":"Gym"`)
	path := "/api/routines/" + created.text("id")
	if location := created.Header.Get("Location"); location != path {
		t.Errorf("location %q", location)
	}
	same(t, "weights", these(created.at("items", 0, "target", "weightKg"), created.at("items", 1, "target", "weightKg")), `[60,null]`)
	same(t, "exercises", names(b.get(path).list("items")), `["Bench press","Overhead press"]`)
	same(t, "list", each(b.get("/api/routines").list(), "itemCount"), `[2]`)

	b.do("PUT", path, object{"name": "  Morning flow  ", "type": "Yoga", "items": []object{
		exercise("target", "Child's pose", object{"durationMinutes": 1}),
		exercise("target", "Downward dog", object{"durationMinutes": 0.5}),
	}}).is(http.StatusOK)
	changed := b.get(path).has(`["Morning flow","Yoga",null]`, "name", "type", "notes")
	same(t, "exercises", names(changed.list("items")), `["Child's pose","Downward dog"]`)
	if changed.text("updatedAt") <= created.text("updatedAt") {
		t.Error("updatedAt did not move")
	}

	b.do("DELETE", path, nil).is(http.StatusNoContent)
	b.do("GET", path, nil).is(http.StatusNotFound)
	b.do("DELETE", path, nil).is(http.StatusNotFound)
}

func TestRoutinesAreYourOwn(t *testing.T) {
	t.Parallel()
	owner, other := newUser(t, "Owner"), newUser(t, "Stranger")
	path := "/api/routines/" + owner.add("/api/routines", pushDay()).text("id")
	other.do("GET", path, nil).is(http.StatusNotFound)
	other.do("PUT", path, with(pushDay(), object{"name": "Hijacked"})).is(http.StatusNotFound)
	other.do("DELETE", path, nil).is(http.StatusNotFound)
	same(t, "their list", other.get("/api/routines").at(), `[]`)
	owner.get(path).has(`["Push day"]`, "name")
}

func TestBadRoutines(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Bad routines")
	for _, c := range []struct {
		kind, name string
		numbers    object
		field      string
	}{
		{"Gym", "Squat", object{"sets": 3}, "items[0].target.reps"},
		{"Gym", "", object{"sets": 3, "reps": 5}, "items[0].name"},
		{"Gym", "Squat", object{"sets": 0, "reps": 5}, "items[0].target.sets"},
		{"Yoga", "Plank", object{"sets": 3, "durationMinutes": 1}, "items[0].target.sets"},
		{"Yoga", "Plank", object{}, "items[0].target.durationMinutes"},
		{"Running", "Run", object{}, "items[0].target"},
		{"Running", "Run", object{"distanceKm": 5, "reps": 2}, "items[0].target.reps"},
	} {
		b.do("POST", "/api/routines", object{"name": "x", "type": c.kind, "items": []object{exercise("target", c.name, c.numbers)}}).complains(c.field)
	}
	for _, name := range []string{"", strings.Repeat("x", 101)} {
		b.do("POST", "/api/routines", object{"name": name, "type": "Gym"}).complains("name")
	}
	laps := make([]object, 51)
	for i := range laps {
		laps[i] = exercise("target", "Lap", object{"distanceKm": 0.4})
	}
	b.do("POST", "/api/routines", object{"name": "Track", "type": "Running", "items": laps}).complains("items")
	b.do("POST", "/api/routines", object{"name": "Mystery", "type": "Pilates"}).is(http.StatusBadRequest)
}

// ---- Workouts ----

func TestWorkouts(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Workouts")
	created := b.add("/api/workouts", gymWorkout("2024-02-10"))
	path := "/api/workouts/" + created.text("id")
	same(t, "exercises", names(created.list("items")), `["Bench press","Push-ups"]`)
	same(t, "list", values(b.get("/api/workouts?from=2024-02-10&to=2024-02-10").list()[0], "exerciseCount", "volumeKg"), `[2,2000]`)
	same(t, "another day", b.get("/api/workouts?from=2024-02-11&to=2024-02-12").at(), `[]`)

	b.do("PUT", path, with(gymWorkout("2024-02-12"), object{"items": []object{
		exercise("actual", "Bench press", object{"sets": 5, "reps": 5, "weightKg": 70}),
	}})).is(http.StatusOK)
	changed := b.get(path).has(`["2024-02-12"]`, "date")
	if items := changed.list("items"); len(items) != 1 || changed.at("items", 0, "actual", "weightKg") != 70.0 {
		t.Errorf("got %v", items)
	}
	newUser(t, "Stranger").do("GET", path, nil).is(http.StatusNotFound)
	b.do("DELETE", path, nil).is(http.StatusNoContent)
	b.do("GET", path, nil).is(http.StatusNotFound)
}

// Sets that differ are logged one by one, also outside focus mode.
func TestWorkoutWithDifferentSets(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Different sets")
	press := func(actual object, sets ...object) object {
		return with(gymWorkout("2024-02-10"), object{"items": []object{{"name": "Press", "actual": actual, "sets": sets}}})
	}
	created := b.add("/api/workouts", press(object{"durationMinutes": 15},
		object{"reps": 10, "weightKg": 50}, object{"reps": 8, "weightKg": 52.5}, object{"reps": 6}))
	path := "/api/workouts/" + created.text("id")
	saved := b.get(path).has(`[false]`, "perSet") // edited in the form
	same(t, "reps", each(saved.list("items", 0, "sets"), "reps"), `[10,8,6]`)
	same(t, "summary", saved.at("items", 0, "actual"), `{"distanceKm":null,"durationMinutes":15,"reps":null,"sets":3,"weightKg":52.5}`)
	same(t, "volume", each(b.get("/api/workouts?from=2024-02-10&to=2024-02-10").list(), "volumeKg"), `[920]`)

	b.do("PUT", path, press(object{}, object{"reps": 12, "weightKg": 50}, object{"reps": 9, "weightKg": 50})).is(http.StatusOK)
	same(t, "changed", each(b.get(path).list("items", 0, "sets"), "reps"), `[12,9]`)
	b.do("PUT", path, press(object{"sets": 3, "reps": 5})).is(http.StatusOK) // back to one line
	same(t, "one line", b.get(path).at("items", 0, "sets"), `[]`)

	b.do("POST", "/api/workouts", press(object{}, object{"reps": 5}, object{"weightKg": 50}, object{"reps": 501})).
		complains("items[0].sets[1]", "items[0].sets[2].reps")
	b.do("POST", "/api/workouts", with(press(object{"durationMinutes": 5}, object{"reps": 5}), object{"type": "Yoga"})).complains("items[0].sets")
}

func TestDeletingTheRoutineKeepsTheWorkout(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Keeper")
	routine := b.add("/api/routines", pushDay()).text("id")
	path := "/api/workouts/" + b.add("/api/workouts", with(gymWorkout("2024-02-13"), object{"routineId": routine})).text("id")
	b.get(path).has(`["`+routine+`"]`, "routineId")
	b.do("DELETE", "/api/routines/"+routine, nil).is(http.StatusNoContent)
	b.get(path).has(`[null,"Push day"]`, "routineId", "name")

	theirs := newUser(t, "Stranger").add("/api/routines", pushDay()).text("id")
	b.do("POST", "/api/workouts", with(gymWorkout("2024-02-14"), object{"routineId": theirs})).complains("routineId")
}

func TestBadWorkouts(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Bad workouts")
	only := func(name string, numbers object) object {
		return object{"items": []object{exercise("actual", name, numbers)}}
	}
	for field, changes := range map[string]object{
		"name":                 {"name": " "},
		"date":                 {"date": today() + 5},
		"items[0].actual.reps": only("Bench", object{"sets": 4}),
		"items[0].actual.sets": {"type": "Yoga"},
		"items[0].actual":      with(only("Run", object{}), object{"type": "Running"}),
	} {
		b.do("POST", "/api/workouts", with(gymWorkout("2024-03-01"), changes)).complains(field)
	}
	b.do("GET", "/api/workouts?from=2024-03-05&to=2024-03-01", nil).is(http.StatusBadRequest)
	b.do("GET", "/api/workouts?from=yesterday", nil).is(http.StatusBadRequest)
	// Gym workouts can have timed cardio, without sets.
	b.add("/api/workouts", with(gymWorkout("2024-05-28"), only("Cardio", object{"durationMinutes": 20})))
}

func TestStatsIncludeANewWorkout(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Stats")
	b.add("/api/workouts", gymWorkout("2024-02-20"))
	stats := b.get("/api/stats?today=2024-02-20").has(`[1,2000]`, "totalWorkouts", "totalVolumeKg")
	same(t, "exercises", names(stats.list("exercises")), `["Bench press","Push-ups"]`)
}

func TestRecords(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Records")
	press := func(date string, kg int) *answer {
		return b.add("/api/workouts", with(gymWorkout(date), object{"items": []object{
			exercise("actual", "Press", object{"sets": 3, "reps": 5, "weightKg": kg}),
		}}))
	}
	same(t, "the first time", press("2024-03-04", 50).at("records"), `[]`)
	second := press("2024-03-06", 55)
	heaviest := find(t, second.list("records"), "kind", "HeaviestWeight")
	same(t, "record", values(heaviest, "exercise", "value", "previous"), `["Press",55,50]`)
	path := "/api/workouts/" + second.text("id")
	if len(b.get(path).list("records")) != len(second.list("records")) { // also when opened later
		t.Error("opened later, the records differ")
	}
	best := func() any {
		return find(t, b.get("/api/records").list(0, "records"), "kind", "HeaviestWeight")["value"]
	}
	if best() != 55.0 {
		t.Errorf("best %v", best())
	}
	b.do("DELETE", path, nil).is(http.StatusNoContent)
	if best() != 50.0 {
		t.Errorf("without the better workout the first is the best again, got %v", best())
	}
	same(t, "someone else's", newUser(t, "Stranger").get("/api/records").at(), `[]`)
}

func TestExerciseHistory(t *testing.T) {
	t.Parallel()
	b := newUser(t, "History")
	const name = "Row / wide grip & more"
	b.add("/api/workouts", with(gymWorkout("2024-02-02"), object{"items": []object{
		exercise("actual", name, object{"sets": 3, "reps": 10, "weightKg": 30}),
	}}))
	same(t, "exercises", names(b.get("/api/exercises").list()), `["Row / wide grip \u0026 more"]`)
	path := "/api/exercises/history?name="
	if kg := b.get(path+url.QueryEscape(name)).at("sessions", 0, "values", "HeaviestWeight"); kg != 30.0 {
		t.Errorf("got %v", kg)
	}
	b.do("GET", path+"%20", nil).is(http.StatusBadRequest)
	newUser(t, "Stranger").do("GET", path+url.QueryEscape(name), nil).is(http.StatusNotFound)
}

func TestImpactOfAWorkout(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Impact")
	goal := b.add("/api/goals", object{"metric": "Workouts", "target": 1}).text("id")
	path := "/api/workouts/" + b.add("/api/workouts", gymWorkout(today().String())).text("id") + "/impact"
	impact := b.get(path + "?today=" + today().String())
	same(t, "goal", values(impact.list("goals")[0], "goalId", "before", "after", "justReached", "streak"), `["`+goal+`",0,1,true,1]`)
	impact.has(`[null]`, "challenge")
	newUser(t, "Stranger").do("GET", path, nil).is(http.StatusNotFound)
}

// ---- Programs and focus mode ----

const planCSV = `Program:,,
Focus test,,
Day 1 - Legs,,
Squat,3 set,10 rep
Leg press (wide stance),4 superset,10 rep
Leg press (narrow stance),,10 rep
Leg extensions,3 set,dropset
20min Cardio,,
Day 3 - Arms,,
Curl,3 set,12 rep`

func (b *browser) importPlan() string {
	b.t.Helper()
	return b.add("/api/programs/import", object{"fileName": "plan.csv", "content": planCSV}).text("id")
}

// follow imports and starts the plan, and gives its first day.
func (b *browser) follow() (program, firstDay string) {
	b.t.Helper()
	program = b.importPlan()
	return program, b.do("POST", "/api/programs/"+program+"/start", nil).is(http.StatusOK).text("nextDay", "id")
}

func (b *browser) active() *answer { b.t.Helper(); return b.get("/api/programs/active") }

// logNextDay logs a workout for the next day of the program.
func (b *browser) logNextDay(date string) *answer {
	b.t.Helper()
	return b.add("/api/workouts", object{"date": date, "name": "Day", "type": "Gym", "programDayId": b.active().text("nextDay", "id")})
}

func TestTheBuiltInProgram(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Built in")
	builtIn := find(t, b.get("/api/programs").list(), "name", "Shape & Tone")
	same(t, "program", values(builtIn, "builtIn", "dayCount"), `[true,40]`)
	path := "/api/programs/" + builtIn["id"].(string)
	detail := b.get(path).has(`[false]`, "canDelete")
	day22 := find(t, detail.list("days"), "dayNumber", 22.0)
	var groups []any
	for _, item := range day22["items"].([]any) {
		groups = append(groups, item.(object)["supersetGroup"])
	}
	same(t, "supersets", groups, `[null,1,1,2,2,null,null]`)
	b.do("DELETE", path, nil).is(http.StatusForbidden)
}

// Doing a later day first leaves the skipped one next in line.
func TestAnotherProgramDay(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Swapper")
	program, first := b.follow()
	day3 := find(t, b.get("/api/programs/"+program).list("days"), "dayNumber", 3.0)["id"]

	b.add("/api/workouts", with(gymWorkout("2024-05-01"), object{"programDayId": day3}))
	b.active().has(`[1]`, "completedDays")
	if next := b.active().text("nextDay", "id"); next != first {
		t.Errorf("next is %s, expected day 1", next)
	}
	b.logNextDay("2024-05-02")
	b.active().has(`[2,null]`, "completedDays", "nextDay")
}

func TestFollowingAProgram(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Follower")
	b.do("GET", "/api/programs/active", nil).is(http.StatusNoContent)
	program, _ := b.follow()
	b.active().has(`[0,2]`, "completedDays", "totalDays")

	first := b.logNextDay("2024-05-01").text("id")
	if number := b.active().at("nextDay", "dayNumber"); number != 3.0 {
		t.Errorf("next is day %v, expected 3", number)
	}
	b.logNextDay("2024-05-02")
	b.active().has(`[2,null]`, "completedDays", "nextDay")

	b.do("DELETE", "/api/workouts/"+first, nil).is(http.StatusNoContent) // puts day 1 back in line
	same(t, "after deleting day 1", these(b.active().at("completedDays"), b.active().at("nextDay", "dayNumber")), `[1,1]`)

	b.do("POST", "/api/programs/"+program+"/start", nil).is(http.StatusOK).has(`[0]`, "completedDays")
	b.do("DELETE", "/api/programs/active", nil).is(http.StatusNoContent)
	b.do("GET", "/api/programs/active", nil).is(http.StatusNoContent)
}

func TestAWorkoutCanOnlyLinkADayYouFollow(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Linker")
	other := b.get("/api/programs/"+b.importPlan()).text("days", 0, "id")
	b.follow()
	b.do("POST", "/api/workouts", with(gymWorkout("2024-05-20"), object{"programDayId": other})).complains("programDayId")
}

func TestDeletingAProgramKeepsTheWorkouts(t *testing.T) {
	t.Parallel()
	b, other := newUser(t, "Cleaner"), newUser(t, "Stranger")
	program, _ := b.follow()
	path := "/api/programs/" + program
	other.do("GET", path, nil).is(http.StatusNotFound)
	other.do("POST", path+"/start", nil).is(http.StatusNotFound)
	other.do("DELETE", path, nil).is(http.StatusNotFound)
	same(t, "summary", values(find(t, b.get("/api/programs").list(), "id", program), "builtIn", "dayCount", "exerciseCount"), `[false,2,6]`)

	workout := b.logNextDay("2024-05-25").text("id")
	b.do("DELETE", path, nil).is(http.StatusNoContent)
	b.do("GET", "/api/programs/active", nil).is(http.StatusNoContent)
	b.get("/api/workouts/"+workout).has(`[null,"Day"]`, "programDayId", "name")
}

func TestABadProgramFile(t *testing.T) {
	t.Parallel()
	newUser(t, "Importer").do("POST", "/api/programs/import", object{"fileName": "bad.csv", "content": "Day 1 - Legs,,\nSquat,4 set,10per"}).
		complains("content").contains("Line 2")
}

const livePath = "/api/workouts/live"

func (b *browser) startFocus(day string) (workout *answer, path string) {
	b.t.Helper()
	workout = b.add(livePath, object{"programDayId": day, "today": "2024-06-03"})
	return workout, "/api/workouts/" + workout.text("id")
}

// saveSets saves the sets of one exercise.
func (b *browser) saveSets(workout *answer, path string, entry int, sets ...object) *answer {
	b.t.Helper()
	return b.do("PUT", path+"/focus", object{"currentEntry": entry, "entries": []object{{"id": workout.at("entries", entry, "id"), "sets": sets}}})
}

func TestFocusStartsWithThePlan(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Focus")
	_, day := b.follow()
	w, path := b.startFocus(day)
	w.has(`["Focus test · Day 1 · Legs",true]`, "name", "inProgress")
	entries := w.list("entries")
	same(t, "exercises", names(entries), `["Squat","Leg press (wide stance)","Leg press (narrow stance)","Leg extensions","Cardio"]`)
	same(t, "supersets", each(entries, "supersetGroup"), `[null,1,1,null,null]`)
	same(t, "dropsets", each(entries, "dropset"), `[false,false,false,true,false]`)
	same(t, "plan", these(w.at("entries", 0, "plan", "sets"), w.at("entries", 0, "plan", "reps"), w.at("entries", 4, "plan", "durationMinutes")), `[3,10,20]`)

	// Only one workout can be in progress.
	id := `["` + w.text("id") + `"]`
	b.get(livePath).has(id, "id")
	b.do("POST", livePath, object{"programDayId": day, "today": "2024-06-03"}).is(http.StatusConflict).has(id, "workoutId")

	b.do("POST", path+"/finish", object{"date": "2024-06-03"}).is(http.StatusBadRequest) // nothing logged
	b.do("DELETE", path, nil).is(http.StatusNoContent)
	b.do("GET", livePath, nil).is(http.StatusNoContent)
}

func TestFocusSetBySet(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Set by set")
	_, day := b.follow()
	w, path := b.startFocus(day)
	saved := b.saveSets(w, path, 0, object{"reps": 8, "weightKg": 60}, object{"reps": 10, "weightKg": 55}, object{"reps": 12, "weightKg": 50}).is(http.StatusOK)
	same(t, "reps", each(saved.list("entries", 0, "sets"), "reps"), `[8,10,12]`)

	// Not counted anywhere while in progress.
	b.get("/api/stats?today=2024-06-03").has(`[0]`, "totalWorkouts")
	b.active().has(`[0]`, "completedDays")

	b.saveSets(w, path, 4, object{"durationMinutes": 22}).is(http.StatusOK).has(`[4]`, "currentEntry")
	done := b.do("POST", path+"/finish", object{"date": "2024-06-03"}).is(http.StatusOK).has(`[false,true]`, "inProgress", "perSet")
	// Skipped exercises are dropped; the logged ones get a one-line summary.
	same(t, "exercises", names(done.list("items")), `["Squat","Cardio"]`)
	same(t, "summary", done.at("items", 0, "actual"), `{"distanceKm":null,"durationMinutes":null,"reps":null,"sets":3,"weightKg":60}`)
	b.do("GET", livePath, nil).is(http.StatusNoContent)
	if next := b.active().text("nextDay", "name"); next != "Arms" {
		t.Errorf("next is %s", next)
	}
	// Volume counts each set: 8 × 60 + 10 × 55 + 12 × 50.
	same(t, "volume", each(b.get("/api/workouts?from=2024-06-03&to=2024-06-03").list(), "volumeKg"), `[1630]`)

	// The form would lose the plan, so it can't change this workout. Focus mode still can.
	b.do("PUT", path, gymWorkout("2024-06-03")).is(http.StatusConflict)
	b.saveSets(b.get(path+"/focus").has(`[false]`, "inProgress"), path, 0, object{"reps": 9, "weightKg": 60}).is(http.StatusOK)
}

func TestFocusShowsLastTimeAndBest(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Earlier")
	for date, numbers := range map[string]object{
		"2024-06-01": {"sets": 3, "reps": 10, "weightKg": 70},
		"2024-05-01": {"sets": 1, "reps": 5, "weightKg": 90},
	} {
		b.add("/api/workouts", with(gymWorkout(date), object{"items": []object{exercise("actual", "squat", numbers)}}))
	}
	_, day := b.follow()
	w, _ := b.startFocus(day)
	set := func(which string) []any {
		return these(w.at("entries", 0, which, "date"), w.at("entries", 0, which, "set", "reps"), w.at("entries", 0, which, "set", "weightKg"))
	}
	same(t, "last", set("last"), `["2024-06-01",10,70]`)
	same(t, "best", set("best"), `["2024-05-01",5,90]`)
	if w.at("entries", 1, "last") != nil {
		t.Error("never done before: nothing to show")
	}
}

func TestBadSetsAreRefused(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Bad sets")
	_, day := b.follow()
	w, path := b.startFocus(day)
	b.saveSets(w, path, 0, object{"reps": 0, "weightKg": 60}, object{"weightKg": 20}).complains("entries[0].sets[0].reps", "entries[0].sets[1]")
}

func TestFocusFromARoutine(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Routine focus")
	run := b.add("/api/routines", object{"name": "Run", "type": "Running", "items": []object{exercise("target", "Run", object{"distanceKm": 5})}}).text("id")
	theirs := newUser(t, "Stranger").add("/api/routines", pushDay()).text("id")
	b.do("POST", livePath, object{"routineId": run}).is(http.StatusBadRequest)
	b.do("POST", livePath, object{"routineId": theirs}).is(http.StatusBadRequest)
	w := b.add(livePath, object{"routineId": b.add("/api/routines", pushDay()).text("id")}).has(`["Push day"]`, "name")
	if kg := w.at("entries", 0, "plan", "weightKg"); kg != 60.0 {
		t.Errorf("planned %v kg", kg)
	}
}

func these(values ...any) []any { return values }
