package config

import (
	"bytes"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPasswordFromAnEnvFileInAFolderAbove(t *testing.T) {
	root := t.TempDir()
	deep := filepath.Join(root, "backend", "internal")
	write(t, filepath.Join(root, ".env"), "# comment\r\nOTHER=1\r\nFITTRACK_DB_PASSWORD=a=b\r\n")
	if err := os.MkdirAll(deep, 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv(PasswordKey, "")
	if url, err := LocalDatabase("fittrack", deep); err != nil || !strings.Contains(url, "fittrack:a=b@localhost:5433/fittrack") {
		t.Errorf("got %q, %v", url, err)
	}
	t.Setenv(PasswordKey, "mine") // the environment goes first
	if url, _ := LocalDatabase("fittrack", deep); !strings.Contains(url, ":mine@") {
		t.Errorf("got %q", url)
	}
}

func TestAnEmptyPasswordCountsAsMissing(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, ".env"), "FITTRACK_DB_PASSWORD=\n")
	t.Setenv(PasswordKey, "")
	if url, err := LocalDatabase("fittrack", root); err == nil {
		t.Errorf("got %q", url)
	}
}

func TestProductionSettings(t *testing.T) {
	for _, key := range []string{"PORT", "DATABASE_URL", "FITTRACK_DOMAIN", "FITTRACK_ORIGINS", InviteCodeKey} {
		t.Setenv(key, "")
	}
	if _, err := Load(false); err == nil {
		t.Error("production without DATABASE_URL must not start")
	}
	t.Setenv("DATABASE_URL", "postgres://db/fittrack")
	t.Setenv("FITTRACK_DOMAIN", "fit.example")
	t.Setenv("FITTRACK_ORIGINS", "https://fit.example, https://www.fit.example")
	c, err := Load(false)
	if err != nil || c.Address != ":8080" || c.API.DevLogin || len(c.API.Passkeys.Origins) != 2 {
		t.Errorf("got %+v, %v", c, err)
	}
}

func TestInviteCode(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://db/fittrack")
	t.Setenv(InviteCodeKey, "too-short")
	if _, err := Load(false); err == nil {
		t.Error("a short code can be guessed, so it must not be accepted")
	}
	t.Setenv(InviteCodeKey, " a-long-enough-code\n")
	if c, err := Load(false); err != nil || c.API.InviteCode != "a-long-enough-code" {
		t.Errorf("got %+v, %v", c, err)
	}
}

func TestDevelopmentOnlyListensOnThisComputer(t *testing.T) {
	t.Setenv("PORT", "")
	t.Setenv("FITTRACK_DOMAIN", "")
	t.Setenv("DATABASE_URL", "postgres://localhost/x")
	c, err := Load(true)
	if err != nil || c.Address != "localhost:5080" || !c.API.DevLogin || c.API.Passkeys.Domain != "localhost" {
		t.Errorf("got %+v, %v", c, err)
	}
}

func write(t *testing.T, file, text string) {
	t.Helper()
	if err := os.WriteFile(file, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestEncryptionKey(t *testing.T) {
	good := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))
	folder := t.TempDir()
	t.Chdir(folder)
	t.Setenv("DATABASE_URL", "postgres://db/fittrack")
	for _, c := range []struct {
		key    string
		ok, on bool
	}{{"", true, false}, {good, true, true}, {"my-secret-word", false, false}} {
		t.Setenv(EncryptionKey, c.key)
		got, err := Load(false)
		if (err == nil) != c.ok || (got.API.Garmin.Box != nil) != c.on {
			t.Errorf("%q: %v", c.key, err)
		}
		if err != nil && strings.Contains(err.Error(), c.key) {
			t.Errorf("the message shows the key: %v", err)
		}
	}

	// The .env file is only for development.
	write(t, filepath.Join(folder, ".env"), EncryptionKey+"="+good+"\r\n")
	t.Setenv(EncryptionKey, "")
	for _, development := range []bool{true, false} {
		if c, err := Load(development); err != nil || (c.API.Garmin.Box != nil) != development {
			t.Errorf("development %v: %v", development, err)
		}
	}
}
