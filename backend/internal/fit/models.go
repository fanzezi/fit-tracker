// Package fit holds what FitTrack is about: workouts, goals, records and the rest, and every calculation
// on them. It knows nothing about the web or the database, and gets "today" passed in, so it is easy to test.
package fit

import (
	"time"

	"github.com/google/uuid"
)

// Target holds the numbers of an exercise: what you plan to do, or what you did. nil means not filled in.
type Target struct {
	Sets            *int `json:"sets"`
	Reps            *int `json:"reps"`
	WeightKg        *Num `json:"weightKg"`
	DurationMinutes *Num `json:"durationMinutes"`
	DistanceKm      *Num `json:"distanceKm"`
}

// Set is one logged set.
type Set struct {
	Reps            *int `json:"reps"`
	WeightKg        *Num `json:"weightKg"`
	DurationMinutes *Num `json:"durationMinutes"`
}

type Routine struct {
	ID        uuid.UUID
	UserID    uuid.UUID
	Name      string
	Type      RoutineType
	Notes     *string
	CreatedAt time.Time
	UpdatedAt time.Time
	Items     []RoutineItem // in order
}

type RoutineItem struct {
	ID     uuid.UUID `json:"id"`
	Name   string    `json:"name"`
	Target Target    `json:"target"`
}

// Workout is one logged workout, or the one going on in focus mode while InProgress.
type Workout struct {
	ID           uuid.UUID
	UserID       uuid.UUID
	RoutineID    *uuid.UUID
	ProgramDayID *uuid.UUID // the program day it completes
	EnrollmentID *uuid.UUID // and for which run through the program
	Name         string
	Type         RoutineType
	Date         Date
	Notes        *string
	InProgress   bool
	CurrentEntry int
	CreatedAt    time.Time
	UpdatedAt    time.Time
	Entries      []Entry // in order
}

// Entry is an exercise in a workout: one line (Actual), or set by set (Sets, with Actual as the summary).
type Entry struct {
	ID            uuid.UUID
	Name          string
	Actual        Target
	Sets          []Set
	Plan          Target
	Dropset       bool
	SupersetGroup *int
}

// Goal is a weekly goal, such as 3 workouts a week. Type nil: every kind of workout counts.
type Goal struct {
	ID        uuid.UUID
	UserID    uuid.UUID
	Metric    GoalMetric
	Type      *RoutineType
	Target    Num
	StartDate Date
	EndDate   *Date
	CreatedAt time.Time
	UpdatedAt time.Time
}

// Challenge is the challenge someone picked for a month (its first day).
type Challenge struct {
	ID        uuid.UUID
	UserID    uuid.UUID
	Month     Date
	Metric    ChallengeMetric
	Target    Num
	CreatedAt time.Time
	UpdatedAt time.Time
}

type Mood struct {
	Date      Date      `json:"date"`
	Score     int       `json:"score"`
	Note      *string   `json:"note"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// Measurement is one body measurement, in kg, % or cm.
type Measurement struct {
	ID    uuid.UUID       `json:"id"`
	Date  Date            `json:"date"`
	Kind  MeasurementKind `json:"kind"`
	Value Num             `json:"value"`
}

// Program is a training program: built in (no owner), or imported by its owner.
type Program struct {
	ID         uuid.UUID
	OwnerID    *uuid.UUID
	BuiltInKey *string
	Name       string
	Days       []ProgramDay // in order
}

type ProgramDay struct {
	ID        uuid.UUID
	ProgramID uuid.UUID
	Position  int
	DayNumber int
	Name      string
	Items     []ProgramItem // in order
}

type ProgramItem struct {
	ID              uuid.UUID `json:"id"`
	Name            string    `json:"name"`
	Sets            *int      `json:"sets"`
	Reps            *int      `json:"reps"`
	DurationMinutes *Num      `json:"durationMinutes"`
	Dropset         bool      `json:"dropset"`
	SupersetGroup   *int      `json:"supersetGroup"`
}

// Enrollment is one run through a program.
type Enrollment struct {
	ID        uuid.UUID
	UserID    uuid.UUID
	ProgramID uuid.UUID
	StartedAt time.Time
}

type User struct {
	ID             uuid.UUID
	DisplayName    string
	DevKey         *string
	PhotoUpdatedAt *time.Time
	SetupDoneAt    *time.Time
	TourDoneAt     *time.Time
	HeightCm       *Num
	BirthDate      *Date
	WeightUnit     WeightUnit
	DistanceUnit   DistanceUnit
	Appearance     Appearance
	CreatedAt      time.Time
	LastLoginAt    time.Time
}

// Appearance is how someone made the app look.
type Appearance struct {
	Theme        Theme      `json:"theme"`
	Accent       Accent     `json:"accent"`
	Background   Background `json:"background"`
	TextSize     TextSize   `json:"textSize"`
	Corners      Corners    `json:"corners"`
	ReduceMotion bool       `json:"reduceMotion"`
}

// DefaultAppearance is the look before anything is changed.
func DefaultAppearance() Appearance { return Appearance{TextSize: MediumText} }

// Passkey is a key someone signs in with. The private half never leaves their device.
type Passkey struct {
	ID           uuid.UUID
	UserID       uuid.UUID
	CredentialID []byte
	PublicKey    []byte
	SignCount    uint32
	Transports   []string
	Name         string
	IsBackedUp   bool
	CreatedAt    time.Time
	LastUsedAt   *time.Time
}

// NewID makes an id that sorts by when it was made (UUID version 7).
func NewID() uuid.UUID { return uuid.Must(uuid.NewV7()) }

// Now is the current time as Postgres stores it: to the microsecond.
func Now() time.Time { return time.Now().UTC().Truncate(time.Microsecond) }
