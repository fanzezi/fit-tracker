package fit

import (
	"strings"
	"testing"
)

const sampleCSV = `Workout,,
,,
Program:,,
shape & tone,,
,,
day 1: LEGS,,
Walking lunges,5 set,10 rep
Straight deadlift,5 set ,12 rep
,,
Day 2 - Chest/delts/arms,,
Thruster,4set,10rep
20min crosstrainer,,
,,
Day 4 - Legs,,
Leg press Wide stance,4superset,10rep
leg press Narrow stance,,10rep
Butterfly delts circle,3set,dropset
Hip thrust,4 superset,10 rep
,,
Day - 48,,
Crunches,3set,15reps`

func parse(t *testing.T, csv string) *Program {
	t.Helper()
	program, problems := ParseProgram(csv, "My plan")
	if program == nil || len(problems) > 0 {
		t.Fatalf("problems: %v", problems)
	}
	return program
}

func TestReadAProgram(t *testing.T) {
	p := parse(t, sampleCSV)
	same(t, "name", p.Name, `"shape \u0026 tone"`)
	same(t, "days", pick(p.Days, func(d ProgramDay) any { return these(d.DayNumber, d.Name) }),
		`[[1,"LEGS"],[2,"Chest/delts/arms"],[4,"Legs"],[48,"Day 48"]]`)
	for i, want := range []string{
		`[["Walking lunges",5,10,null,false,null],["Straight deadlift",5,12,null,false,null]]`,
		`[["Thruster",4,10,null,false,null],["Crosstrainer",null,null,20,false,null]]`,
		// The second superset row takes the sets of the first. A "superset" nobody joins is a normal exercise.
		`[["Leg press Wide stance",4,10,null,false,1],["leg press Narrow stance",4,10,null,false,1],` +
			`["Butterfly delts circle",3,null,null,true,null],["Hip thrust",4,10,null,false,null]]`,
		`[["Crunches",3,15,null,false,null]]`,
	} {
		same(t, p.Days[i].Name, pick(p.Days[i].Items, func(e ProgramItem) any {
			return these(e.Name, e.Sets, e.Reps, e.DurationMinutes, e.Dropset, e.SupersetGroup)
		}), want)
	}
}

func TestProgramFilesOfOtherShapes(t *testing.T) {
	if name := parse(t, "Day 1 - Full body,,\nSquat,3 set,10 rep").Name; name != "My plan" {
		t.Errorf("without a program row the file name is used, got %q", name)
	}
	if name := parse(t, "Day 1 - Push;;\n\"Press, seated\";3 set;10 rep").Days[0].Items[0].Name; name != "Press, seated" {
		t.Errorf("got %q", name)
	}
}

func TestProgramProblemsNameTheLine(t *testing.T) {
	for csv, want := range map[string]string{
		"Day 1 - Legs,,\nSquat,lots,10 rep":                     `Line 2: couldn't read the sets "lots"`,
		"Day 1 - Legs,,\nSquat,4 set,10per":                     `Line 2: couldn't read the reps "10per"`,
		"Day 1 - Legs,,\nSquat,,10 rep":                         `Line 2: "Squat" has no sets`,
		"Squat,4 set,10 rep":                                    `Line 1: "Squat" comes before the first`,
		"Day 1 - Legs,,\n,,\nDay 2 - Arms,,\nCurl,3 set,12 rep": `Day 1 has no exercises`,
		"Workout,,\nhello,,":                                    `No days found`,
		"Day 1 - Legs,,\nSquat,99 set,10 rep":                   `Line 2: sets must be between 1 and 50`,
	} {
		program, problems := ParseProgram(csv, "file")
		if program != nil || count(problems, func(p string) bool { return strings.HasPrefix(p, want) }) == 0 {
			t.Errorf("%q: got %v, want %s", csv, problems, want)
		}
	}
}
