package fit

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	NameMaxLength   = 100
	MaxItems        = 50 // exercises per routine, workout or program day
	MaxProgramDays  = 200
	MaxCSVLength    = 256 * 1024
	maxMinutesInDay = 1440
)

const space = `[\s\p{Z}]*`

var (
	dayHeader     = regexp.MustCompile(`(?i)^day` + space + `[-:.]?` + space + `(\d{1,3})` + space + `(?:[-:–]` + space + `(.*))?$`)
	programHeader = regexp.MustCompile(`(?i)^program` + space + `:` + space + `(.*)$`)
	timedExercise = regexp.MustCompile(`(?i)^(\d+(?:[.,]\d+)?)` + space + `min(?:s|utes?)?\b` + space + `(.*)$`)
	setsCell      = regexp.MustCompile(`(?i)^(\d{1,3})` + space + `(sets?|supersets?)?$`)
	repsCell      = regexp.MustCompile(`(?i)^(\d{1,3})` + space + `(reps?)?$`)
	dropsetCell   = regexp.MustCompile(`(?i)^drop` + space + `-?` + space + `sets?$`)
)

// programParser remembers where it is while reading the rows of a program from top to bottom.
type programParser struct {
	name       string
	expectName bool // the row after "Program:" is the name
	days       []ProgramDay
	superset   *int // the superset being filled, and its number of sets
	setsOfIt   *int
	supersets  int
	errors     []string
}

// ParseProgram reads a program from a 3-column CSV (name, sets, reps), as exported from a spreadsheet:
//
//	Program:,,
//	Shape & Tone,,
//	Day 1 - Legs,,
//	Walking lunges,5 set,10 rep
//	Leg press (wide),4 superset,10 rep      ← starts a superset…
//	Leg press (narrow),,10 rep              ← …joined by the rows below with no sets
//	Butterfly delts circle,3 set,dropset
//	20min Cardio,,                          ← timed exercise
//
// Day numbers may skip (the gaps are rest days). It returns the program, or the problems found, with
// line numbers.
func ParseProgram(csv, fallbackName string) (*Program, []string) {
	var p programParser
	lines := strings.Split(strings.ReplaceAll(strings.ReplaceAll(csv, "\r\n", "\n"), "\r", "\n"), "\n")
	delimiter := detectDelimiter(lines)
	for i, line := range lines {
		cells := append(splitLine(line, delimiter), "", "", "")
		p.row(i+1, strings.TrimSpace(cells[0]), strings.TrimSpace(cells[1]), strings.TrimSpace(cells[2]))
	}
	p.closeDay()

	if len(p.days) == 0 {
		p.errors = append(p.errors, `No days found. Each day starts with a row like "Day 1 - Legs".`)
	} else if len(p.days) > MaxProgramDays {
		p.errors = append(p.errors, fmt.Sprintf("A program can have at most %d days.", MaxProgramDays))
	}
	if len(p.errors) > 0 {
		return nil, p.errors
	}

	name := p.name
	if name == "" {
		name = strings.TrimSpace(fallbackName)
	}
	if name == "" {
		name = "Imported program"
	}
	return &Program{Name: Shorten(name, NameMaxLength), Days: p.days}, nil
}

func (p *programParser) fail(line int, format string, args ...any) {
	p.errors = append(p.errors, fmt.Sprintf("Line %d: ", line)+fmt.Sprintf(format, args...))
}

func (p *programParser) row(line int, first, sets, reps string) {
	if first == "" && sets == "" && reps == "" {
		return
	}

	if len(p.days) == 0 && p.name == "" {
		if p.expectName {
			p.name, p.expectName = first, false
			return
		}
		if m := programHeader.FindStringSubmatch(first); m != nil {
			p.name = strings.TrimSpace(m[1])
			p.expectName = p.name == ""
			return
		}
		if strings.EqualFold(first, "workout") || strings.EqualFold(first, "workouts") {
			return // sheet title
		}
	}

	if sets == "" && reps == "" {
		if m := dayHeader.FindStringSubmatch(first); m != nil {
			p.closeDay()
			number, _ := strconv.Atoi(m[1])
			name := strings.TrimSpace(m[2])
			if name == "" {
				name = fmt.Sprintf("Day %d", number)
			}
			if Length(name) > NameMaxLength {
				p.fail(line, "the day name is longer than %d characters.", NameMaxLength)
			}
			p.days = append(p.days, ProgramDay{ID: NewID(), Position: len(p.days), DayNumber: number, Name: name})
			p.superset, p.supersets = nil, 0
			return
		}
	}

	if len(p.days) == 0 {
		p.fail(line, `"%s" comes before the first "Day 1 - …" row.`, first)
		return
	}
	p.exercise(line, first, sets, reps)
}

func (p *programParser) exercise(line int, name, sets, reps string) {
	if name == "" {
		p.fail(line, "the exercise name is empty.")
		return
	}
	if Length(name) > NameMaxLength {
		p.fail(line, "the exercise name is longer than %d characters.", NameMaxLength)
		return
	}
	day := &p.days[len(p.days)-1]
	item := ProgramItem{ID: NewID(), Name: name}

	// "20min Cardio" with no sets or reps: a timed exercise.
	if m := timedExercise.FindStringSubmatch(name); m != nil && sets == "" && reps == "" {
		minutes, err := ParseNum(strings.ReplaceAll(m[1], ",", "."))
		if err != nil || !minutes.Positive() || N(maxMinutesInDay).Less(minutes) {
			p.fail(line, "the duration must be more than 0 and at most %d minutes.", maxMinutesInDay)
			return
		}
		item.DurationMinutes = &minutes
		if item.Name = capitalize(strings.TrimSpace(m[2])); item.Name == "" {
			item.Name = "Cardio"
		}
		day.Items = append(day.Items, item)
		p.superset = nil
		return
	}

	if sets == "" {
		// Empty sets: this exercise belongs to the superset above.
		if p.superset == nil {
			p.fail(line, `"%s" has no sets. (Only the second exercise of a superset may leave sets empty.)`, name)
			return
		}
		item.Sets, item.SupersetGroup = p.setsOfIt, p.superset
	} else if m := setsCell.FindStringSubmatch(sets); m != nil {
		n, _ := strconv.Atoi(m[1])
		item.Sets = &n
		p.superset = nil
		if strings.HasPrefix(strings.ToLower(m[2]), "super") {
			p.supersets++
			group := p.supersets
			p.superset, p.setsOfIt, item.SupersetGroup = &group, &n, &group
		}
	} else {
		p.fail(line, `couldn't read the sets "%s" (expected e.g. "4 set" or "4 superset").`, sets)
		return
	}

	if dropsetCell.MatchString(reps) {
		item.Dropset = true
	} else if m := repsCell.FindStringSubmatch(reps); m != nil {
		n, _ := strconv.Atoi(m[1])
		item.Reps = &n
	} else if reps != "" { // empty is fine: reps left for the user to fill in
		p.fail(line, `couldn't read the reps "%s" (expected e.g. "10 rep" or "dropset").`, reps)
		return
	}

	if *item.Sets < 1 || *item.Sets > 50 {
		p.fail(line, "sets must be between 1 and 50.")
	}
	if item.Reps != nil && (*item.Reps < 1 || *item.Reps > 500) {
		p.fail(line, "reps must be between 1 and 500.")
	}
	day.Items = append(day.Items, item)
}

// closeDay does the end-of-day checks, plus: a "superset" with nobody joining it is just a normal exercise.
func (p *programParser) closeDay() {
	if len(p.days) == 0 {
		return
	}
	day := &p.days[len(p.days)-1]
	if len(day.Items) == 0 {
		p.errors = append(p.errors, fmt.Sprintf("Day %d has no exercises.", day.DayNumber))
	}
	if len(day.Items) > MaxItems {
		p.errors = append(p.errors, fmt.Sprintf("Day %d has more than %d exercises.", day.DayNumber, MaxItems))
	}
	members := map[int]int{}
	for _, item := range day.Items {
		if item.SupersetGroup != nil {
			members[*item.SupersetGroup]++
		}
	}
	for i := range day.Items {
		if g := day.Items[i].SupersetGroup; g != nil && members[*g] == 1 {
			day.Items[i].SupersetGroup = nil
		}
	}
}

func capitalize(s string) string {
	r, size := utf8.DecodeRuneInString(s)
	if size == 0 {
		return s
	}
	return string(unicode.ToUpper(r)) + s[size:]
}

// detectDelimiter: Excel in many European locales (Swedish included) saves CSV with semicolons. The first
// line that has either character (outside quotes) decides.
func detectDelimiter(lines []string) rune {
	for _, line := range lines {
		quoted := false
		for _, c := range line {
			if c == '"' {
				quoted = !quoted
			} else if !quoted && (c == ',' || c == ';') {
				return c
			}
		}
	}
	return ','
}

// splitLine splits one CSV line, honouring "quoted, cells" and "" escapes.
func splitLine(line string, delimiter rune) []string {
	var cells []string
	var cell strings.Builder
	quoted := false
	runes := []rune(line)
	for i := 0; i < len(runes); i++ {
		switch c := runes[i]; {
		case quoted && c == '"' && i+1 < len(runes) && runes[i+1] == '"':
			cell.WriteRune('"')
			i++
		case c == '"':
			quoted = !quoted
		case c == delimiter && !quoted:
			cells = append(cells, cell.String())
			cell.Reset()
		default:
			cell.WriteRune(c)
		}
	}
	return append(cells, cell.String())
}
