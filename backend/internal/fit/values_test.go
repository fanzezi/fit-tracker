package fit

import (
	"encoding/json"
	"testing"
	"time"
)

func TestNumbersAreExact(t *testing.T) {
	same(t, "0.1 + 0.2", Dec("0.1").Add(Dec("0.2")), `0.3`)
	same(t, "a third has 28 decimals", N(1).Div(N(3)), `0.3333333333333333333333333333`)
	same(t, "halves round to even", these(Dec("2.5").RoundEven(0), Dec("3.5").RoundEven(0)), `[2,4]`)
	same(t, "or up", these(Dec("181.25").RoundHalfUp(1), Dec("2.5").RoundHalfUp(0)), `[181.3,3]`)
}

func TestNumbersFromJSON(t *testing.T) {
	for text, ok := range map[string]bool{
		`60`: true, `62.50`: true, `1e3`: true, `-1`: true,
		`"60"`: true, `"x"`: false, `1e40`: false, `1e999999999`: false, `true`: false,
	} {
		var n Num
		if err := json.Unmarshal([]byte(text), &n); (err == nil) != ok {
			t.Errorf("%s: error %v, should be accepted: %v", text, err, ok)
		}
	}
}

func TestDates(t *testing.T) {
	d := day(2026, 12, 22) // a Tuesday
	same(t, "date", these(d, d+10, d.StartOfWeek(), d.StartOfMonth(), d.DaysInMonth()),
		`["2026-12-22","2027-01-01","2026-12-21","2026-12-01",31]`)
	if (d-1).StartOfWeek() != d-1 || (d+5).StartOfWeek() != d-1 {
		t.Error("weeks run from Monday to Sunday")
	}
	if day(2028, 2, 1).DaysInMonth() != 29 {
		t.Error("2028 is a leap year")
	}
	if DateOf(time.Date(2026, 12, 22, 23, 59, 0, 0, time.UTC)) != d {
		t.Error("the time of day must not matter")
	}
	for _, text := range []string{"", "2026-1-1", "2026-13-01", "2026-02-30", "tomorrow", "2026-12-22T00:00:00"} {
		if got, err := ParseDate(text); err == nil {
			t.Errorf("%q was read as %s", text, got)
		}
	}
}

func TestEnumsAreSentByName(t *testing.T) {
	var kinds []RoutineType
	if err := json.Unmarshal([]byte(`["Gym","yoga","RUNNING"]`), &kinds); err != nil {
		t.Fatal(err)
	}
	same(t, "kinds", kinds, `["Gym","Yoga","Running"]`)
	for _, text := range []string{`"Pilates"`, `""`, `2`, `null`} {
		var kind RoutineType
		if json.Unmarshal([]byte(text), &kind) == nil {
			t.Errorf("%s was read as %s", text, kind)
		}
	}
}
