package fit

import (
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

// Date is a calendar day without a time or time zone, counted in days since 1 January of year 1.
// So days can be compared and subtracted like numbers: d+1 is the next day.
type Date int

const (
	dateLayout       = "2006-01-02"
	secondsToYearOne = 62135596800 // from 0001-01-01 to 1970-01-01
	secondsPerDay    = 24 * 60 * 60
)

func NewDate(year int, month time.Month, day int) Date {
	return DateOf(time.Date(year, month, day, 0, 0, 0, 0, time.UTC))
}

// DateOf is the day of a moment, in the moment's own time zone.
func DateOf(t time.Time) Date {
	y, m, d := t.Date()
	midnight := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
	return Date((midnight.Unix() + secondsToYearOne) / secondsPerDay)
}

// ParseDate reads "2026-12-17".
func ParseDate(s string) (Date, error) {
	t, err := time.Parse(dateLayout, s)
	if err != nil || t.Year() < 1 {
		return 0, errors.New("dates look like 2026-12-17")
	}
	return DateOf(t), nil
}

func (d Date) Time() time.Time       { return time.Unix(int64(d)*secondsPerDay-secondsToYearOne, 0).UTC() }
func (d Date) Year() int             { return d.Time().Year() }
func (d Date) Month() time.Month     { return d.Time().Month() }
func (d Date) Day() int              { return d.Time().Day() }
func (d Date) Weekday() time.Weekday { return d.Time().Weekday() }
func (d Date) String() string        { return d.Time().Format(dateLayout) }

// StartOfWeek is the Monday of this day's week.
func (d Date) StartOfWeek() Date { return d - Date((int(d.Weekday())+6)%7) }

// StartOfMonth is the first day of this day's month.
func (d Date) StartOfMonth() Date { return NewDate(d.Year(), d.Month(), 1) }

// DaysInMonth is how many days this day's month has.
func (d Date) DaysInMonth() int { return NewDate(d.Year(), d.Month()+1, 0).Day() }

// AddYears moves by whole years. 29 February becomes the 28th in a year without one.
func (d Date) AddYears(years int) Date {
	month := NewDate(d.Year()+years, d.Month(), 1)
	return month + Date(min(d.Day(), month.DaysInMonth())-1)
}

func (d Date) MarshalText() ([]byte, error) { return []byte(d.String()), nil }

func (d *Date) UnmarshalText(b []byte) (err error) {
	*d, err = ParseDate(string(b))
	return err
}

// ScanDate reads a Postgres date.
func (d *Date) ScanDate(v pgtype.Date) error {
	if !v.Valid || v.InfinityModifier != pgtype.Finite {
		return errors.New("no date")
	}
	*d = DateOf(v.Time)
	return nil
}

// DateValue writes a Postgres date.
func (d Date) DateValue() (pgtype.Date, error) { return pgtype.Date{Time: d.Time(), Valid: true}, nil }
