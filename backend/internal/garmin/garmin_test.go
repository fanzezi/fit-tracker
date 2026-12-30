package garmin

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

// pretend is a Garmin that gives out numbered tokens, and only takes the latest.
type pretend struct {
	tokens   int
	refuse   bool // every token
	status   int  // for searches, when not 0
	searched []string
	answer   string // to a request for a token; %s is the token
}

func (p *pretend) token() string { return "token-" + strings.Repeat("x", p.tokens) }

func (p *pretend) start(t *testing.T) *Client {
	if p.answer == "" {
		p.answer = "%s"
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST "+tokenPath, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "ApiKey the-key" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Header.Get("Accept") != "*/*" {
			w.WriteHeader(http.StatusNotAcceptable)
			return
		}
		p.tokens++
		_, _ = w.Write([]byte(strings.ReplaceAll(p.answer, "%s", p.token())))
	})
	mux.HandleFunc("GET "+searchPath, func(w http.ResponseWriter, r *http.Request) {
		p.searched = append(p.searched, r.URL.RawQuery)
		switch {
		case p.refuse || r.Header.Get("Authorization") != "Bearer "+p.token():
			w.WriteHeader(http.StatusUnauthorized)
		case p.status != 0:
			w.WriteHeader(p.status)
		default:
			_, _ = w.Write([]byte(`[{"activityId":21000000001,"activityName":"Morning run","startTimeLocal":"2026-10-19 11:36:36",
				"activityType":{"typeKey":"running"},"distance":1782.4000244140625,"duration":790.931884765625,"startLatitude":1.5}]`))
		}
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return NewAt(server.URL, "the-key")
}

func TestReadsActivities(t *testing.T) {
	for _, answer := range []string{"%s", `"%s"`, `{"access_token":"%s"}`, `{"accessToken":"%s"}`} {
		p := &pretend{answer: answer}
		c := p.start(t)
		for range 2 {
			list, err := c.Activities(context.Background(), 20, 21)
			if err != nil || len(list) != 1 || list[0].ID != 21000000001 {
				t.Fatalf("%s: got %v, %v", answer, list, err)
			}
		}
		if p.tokens != 1 {
			t.Errorf("%s: asked for %d tokens, but one lasts a day", answer, p.tokens)
		}
		if p.searched[0] != "limit=21&start=20" {
			t.Errorf("searched %q", p.searched[0])
		}
	}
}

func TestFindsOneActivity(t *testing.T) {
	p := &pretend{}
	c := p.start(t)
	day := fit.NewDate(2026, 10, 19)
	if a, err := c.Activity(context.Background(), 21000000001, day); err != nil || a.Title != "Morning run" {
		t.Errorf("got %v, %v", a, err)
	}
	if p.searched[0] != "endDate=2026-10-19&limit=99&startDate=2026-10-19" {
		t.Errorf("searched %q", p.searched[0])
	}
	if _, err := c.Activity(context.Background(), 5, day); !errors.Is(err, ErrNotFound) {
		t.Errorf("got %v", err)
	}
}

func TestAsksForANewTokenOnce(t *testing.T) {
	p := &pretend{}
	c := p.start(t)
	if _, err := c.Activities(context.Background(), 0, 1); err != nil {
		t.Fatal(err)
	}
	p.tokens++ // the token we have no longer works
	if _, err := c.Activities(context.Background(), 0, 1); err != nil {
		t.Errorf("a new token should have worked: %v", err)
	}
	p.refuse, p.searched = true, nil
	if _, err := c.Activities(context.Background(), 0, 1); !errors.Is(err, ErrRefused) || len(p.searched) != 2 {
		t.Errorf("got %v after %d searches", err, len(p.searched))
	}
}

func TestGarminProblems(t *testing.T) {
	busy := (&pretend{status: http.StatusTooManyRequests}).start(t)
	if _, err := busy.Activities(context.Background(), 0, 1); !errors.Is(err, ErrBusy) {
		t.Errorf("got %v", err)
	}
	wrong := (&pretend{}).start(t)
	wrong.key = "wrong-key"
	if _, err := wrong.Activities(context.Background(), 0, 1); !errors.Is(err, ErrRefused) || strings.Contains(err.Error(), "wrong-key") {
		t.Errorf("got %v", err)
	}
	strange := (&pretend{answer: `{"other":"%s"}`}).start(t)
	if _, err := strange.Activities(context.Background(), 0, 1); err == nil || strings.Contains(err.Error(), "token-") {
		t.Errorf("got %v", err)
	}
}

func TestNeverFollowsARedirect(t *testing.T) {
	reached := false
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached = true }))
	defer other.Close()
	garmin := httptest.NewServer(http.RedirectHandler(other.URL, http.StatusTemporaryRedirect))
	defer garmin.Close()
	if _, err := NewAt(garmin.URL, "the-key").Activities(context.Background(), 0, 1); err == nil || reached {
		t.Errorf("got %v, reached the other address: %v", err, reached)
	}
}

func TestActivityAsAWorkout(t *testing.T) {
	today := fit.NewDate(2026, 12, 30)
	for _, c := range []struct{ kind, numbers, want string }{
		{"running", `"distance":1782.4,"duration":790.93`, "Running|Running|1.78|13.1822"},
		{"treadmill_running", `"duration":1800`, "Running|Treadmill running|-|30"},
		{"virtual_run", `"distance":5000`, "Running|Virtual run|5|-"},
		{"yoga", `"distance":3,"duration":1800`, "Yoga|Yoga|-|30"},
		{"walking", `"distance":3900,"duration":2844`, "Other|Walking|3.9|47.4"},
		{"rowing_v2", `"distance":1560,"duration":1074`, "Other|Rowing|1.56|17.9"},
		{"stand_up_paddleboarding_v2", `"distance":0,"duration":1476`, "Other|Stand up paddleboarding|-|24.6"},
		{"", `"duration":60`, "Other|Activity|-|1"},
		{"strength_training", `"duration":2700`, "no"},
		{"running", `"distance":0,"duration":0.1`, "no"},
		{"yoga", `"distance":500`, "no"},
		{"cycling", `"distance":2000000`, "no"}, // more than a workout can have
	} {
		var a Activity
		text := `{"activityId":1,"startTimeLocal":"2026-12-28 23:30:00","activityType":{"typeKey":"` + c.kind + `"},` + c.numbers + `}`
		if err := json.Unmarshal([]byte(text), &a); err != nil {
			t.Fatal(err)
		}
		got := "no"
		if w := a.Workout(today); w != nil {
			e := w.Entries[0]
			got = strings.Join([]string{w.Type.String(), e.Name, show(e.Actual.DistanceKm), show(e.Actual.DurationMinutes)}, "|")
			if w.Name != e.Name || w.Date != today-2 {
				t.Errorf("%s: name %q on %s", c.kind, w.Name, w.Date)
			}
		}
		if got != c.want {
			t.Errorf("%s: got %s, want %s", c.kind, got, c.want)
		}
	}
}

func show(n *fit.Num) string {
	if n == nil {
		return "-"
	}
	return n.String()
}
