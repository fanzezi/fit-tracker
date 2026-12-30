package secret

import (
	"bytes"
	"encoding/base64"
	"strings"
	"testing"
)

func box(t *testing.T, fill string) *Box {
	t.Helper()
	b, err := New(base64.StdEncoding.EncodeToString([]byte(strings.Repeat(fill, KeySize))))
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestBox(t *testing.T) {
	b := box(t, "a")
	sealed := b.Seal("garmin-key", "anna")
	if bytes.Contains(sealed, []byte("garmin")) || bytes.Equal(sealed, b.Seal("garmin-key", "anna")) {
		t.Error("the text shows, or the same text looks the same twice")
	}
	if text, err := b.Open(sealed, "anna"); text != "garmin-key" || err != nil {
		t.Errorf("%q, %v", text, err)
	}
	changed := bytes.Clone(sealed)
	changed[len(changed)-1] ^= 1
	for what, open := range map[string]func() (string, error){
		"another owner": func() (string, error) { return b.Open(sealed, "bo") },
		"another key":   func() (string, error) { return box(t, "b").Open(sealed, "anna") },
		"changed":       func() (string, error) { return b.Open(changed, "anna") },
		"cut off":       func() (string, error) { return b.Open(sealed[:5], "anna") },
		"empty":         func() (string, error) { return b.Open(nil, "anna") },
	} {
		if text, err := open(); err == nil || text != "" {
			t.Errorf("%s: opened as %q", what, text)
		}
	}
}

func TestNewRefusesWeakKeys(t *testing.T) {
	for _, key := range []string{"", "hunter2-hunter2", base64.StdEncoding.EncodeToString([]byte("short"))} {
		if _, err := New(key); err == nil || (key != "" && strings.Contains(err.Error(), key)) {
			t.Errorf("%q: %v", key, err)
		}
	}
}
