package fit

import (
	"testing"
	"time"
)

var first = day(2026, 12, 1)

func brief(records []NewRecord) []any {
	return pick(records, func(r NewRecord) any { return these(r.Exercise, r.Kind, r.Value, r.Previous) })
}

func TestTheFirstTimeIsNotARecordButBeatingItIs(t *testing.T) {
	start, better := workout(first, Gym, lift("Bench press", 3, 10, "60")), workout(first+2, Gym, lift("bench press ", 3, 8, "65"))
	all := []*Workout{start, better}
	same(t, "first", RecordsSetIn(start.ID, all), `[]`)
	same(t, "second", brief(RecordsSetIn(better.ID, all)),
		`[["bench press","HeaviestWeight",65,60],["bench press","OneRepMax",82.3,80]]`)
}

func TestATieIsNotARecordAndTheDateCounts(t *testing.T) {
	later, backdated := workout(first+5, Gym, lift("Squat", 1, 5, "100")), workout(first+1, Gym, lift("Squat", 1, 5, "100"))
	backdated.CreatedAt = later.CreatedAt.Add(24 * time.Hour) // logged afterwards, done earlier
	all := []*Workout{later, backdated}
	same(t, "records", these(RecordsSetIn(later.ID, all), RecordsSetIn(backdated.ID, all)), `[[],[]]`)
}

func TestVolumeAndBodyweightReps(t *testing.T) {
	second := workout(first+1, Gym, lift("Row", 5, 10, "40"), lift("Push-ups", 2, 20, ""))
	same(t, "records", brief(RecordsSetIn(second.ID, []*Workout{
		workout(first, Gym, lift("Row", 3, 10, "40"), lift("Push-ups", 3, 15, "")), second,
	})), `[["Row","MostVolume",2000,1200],["Push-ups","MostReps",20,15]]`)
}

func TestNoRepsRecordForAWeightedExercise(t *testing.T) {
	third := workout(first+2, Gym, lift("Bench press", 3, 12, ""))
	all := []*Workout{workout(first, Gym, lift("Bench press", 3, 10, "60")), workout(first+1, Gym, lift("Bench press", 3, 8, "")), third}
	same(t, "records", RecordsSetIn(third.ID, all), `[]`)
	for _, r := range CurrentRecords(all)[0].Records {
		if r.Kind == MostReps {
			t.Error("a weighted exercise has no reps record")
		}
	}
}

func TestLowerPaceIsBetter(t *testing.T) {
	quick, sprint := workout(first+1, Running, timed("Run", "3", "16.5")), workout(first+2, Running, timed("Run", "0.5", "2"))
	all := []*Workout{workout(first, Running, timed("Run", "5", "30")), quick, sprint}
	same(t, "pace", brief(RecordsSetIn(quick.ID, all)), `[["Run","FastestPace",5.5,6]]`)
	same(t, "under 1 km doesn't count", RecordsSetIn(sprint.ID, all), `[]`)
}

func TestManyRepsGiveNoOneRepMax(t *testing.T) {
	second := workout(first+1, Gym, lift("Curl", 1, 20, "15"))
	same(t, "records", brief(RecordsSetIn(second.ID, []*Workout{workout(first, Gym, lift("Curl", 3, 10, "10")), second})),
		`[["Curl","HeaviestWeight",15,10]]`)
}

func TestSetsLoggedOneByOneUseTheBestSet(t *testing.T) {
	focus := workout(first+1, Gym, Entry{Name: "Deadlift", Sets: []Set{
		{Reps: ptr(5), WeightKg: number("100")}, {Reps: ptr(3), WeightKg: number("110")},
	}})
	same(t, "records", brief(RecordsSetIn(focus.ID, []*Workout{workout(first, Gym, lift("Deadlift", 1, 5, "100")), focus})),
		`[["Deadlift","HeaviestWeight",110,100],["Deadlift","MostVolume",830,500],["Deadlift","OneRepMax",121,116.7]]`)
}

func TestCurrentRecords(t *testing.T) {
	running := workout(first+1, Running, timed("Run", "5", "30"))
	running.InProgress = true // not finished: ignored
	current := CurrentRecords([]*Workout{
		workout(first, Gym, lift("Bench press", 3, 10, "60"), timed("Yoga flow", "", "20")),
		workout(first+3, Gym, lift("Bench press", 3, 10, "62.5")), running,
	})
	same(t, "exercises", pick(current, func(e ExerciseRecords) string { return e.Exercise }), `["Bench press","Yoga flow"]`)
	heaviest, flow := current[0].Records[0], current[1].Records[0]
	same(t, "bench", these(heaviest.Kind, heaviest.Value, heaviest.Date, heaviest.Previous), `["HeaviestWeight",62.5,"2026-12-04",60]`)
	same(t, "flow", these(flow.Kind, flow.Value, flow.Previous), `["LongestDuration",20,null]`)
}

func TestListExercises(t *testing.T) {
	unfinished := workout(first+9, Gym, lift("Deadlift", 1, 5, "120"))
	unfinished.InProgress = true
	same(t, "list", ListExercises([]*Workout{
		workout(first, Gym, lift("bench press", 3, 10, "60")),
		workout(first+3, Gym, lift("Bench press ", 3, 8, "65"), lift("Bench press", 3, 6, "70"), lift("Squat", 3, 5, "100")),
		workout(first+1, Yoga, timed("Flow", "", "20")), unfinished,
	}), `[{"name":"Bench press","type":"Gym","timesLogged":2,"firstDate":"2026-12-01","lastDate":"2026-12-04","lastWeightKg":65},`+
		`{"name":"Squat","type":"Gym","timesLogged":1,"firstDate":"2026-12-04","lastDate":"2026-12-04","lastWeightKg":100},`+
		`{"name":"Flow","type":"Yoga","timesLogged":1,"firstDate":"2026-12-02","lastDate":"2026-12-02","lastWeightKg":null}]`)
}

func TestExerciseHistory(t *testing.T) {
	all := []*Workout{
		workout(first, Gym, lift("Bench press", 3, 10, "60")),
		workout(first+3, Gym, lift("Bench press", 3, 8, "65"), lift("bench press", 3, 12, "")),
		workout(first+5, Gym, lift("Squat", 3, 5, "100")),
	}
	h := HistoryOf(" BENCH PRESS", all)
	if h == nil || len(h.Sessions) != 2 {
		t.Fatalf("got %+v", h)
	}
	newest := h.Sessions[0]
	same(t, "history", these(h.Name, newest.Date, h.Sessions[1].Date, len(newest.Parts), newest.NewRecords, h.Sessions[1].NewRecords),
		`["Bench press","2026-12-04","2026-12-01",2,["HeaviestWeight","OneRepMax"],[]]`)
	if _, reps := newest.Values[MostReps]; reps || !newest.Values[HeaviestWeight].Equal(N(65)) {
		t.Errorf("values %v", newest.Values)
	}
	if HistoryOf("Deadlift", all) != nil {
		t.Error("never done: no history")
	}
}
