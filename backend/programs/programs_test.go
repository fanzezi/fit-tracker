package programs

import (
	"testing"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

func TestShapeAndTone(t *testing.T) {
	csv, err := files.ReadFile("shape-and-tone.csv")
	if err != nil {
		t.Fatal(err)
	}
	p, problems := fit.ParseProgram(string(csv), "file")
	if p == nil {
		t.Fatal(problems)
	}
	// Day 1 to 55, with 15 rest days.
	if p.Name != "Shape & Tone" || len(p.Days) != 40 || p.Days[39].DayNumber != 55 || p.Days[0].Name != "Legs" {
		t.Errorf("got %q with %d days", p.Name, len(p.Days))
	}
	for _, d := range p.Days {
		if d.DayNumber != 22 {
			continue
		}
		perGroup := map[int]int{}
		for _, item := range d.Items {
			if item.SupersetGroup != nil {
				perGroup[*item.SupersetGroup]++
			}
		}
		if perGroup[1] != 2 || perGroup[2] != 2 { // leg press wide + narrow, straight + sumo deadlift
			t.Errorf("supersets on day 22: %v", perGroup)
		}
	}
}
