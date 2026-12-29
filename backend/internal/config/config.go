// Package config reads FitTrack's settings from environment variables.
package config

import (
	"bufio"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/fanzezi/fit-tracker/backend/internal/api"
)

// PasswordKey is the local database's password, in the environment or in the .env file (which git ignores).
const PasswordKey = "FITTRACK_DB_PASSWORD"

// InviteCodeKey is the code people need to make an account on the live site. Without it nobody can.
const InviteCodeKey = "FITTRACK_INVITE_CODE"

// inviteCodeMinLength keeps the code too long to guess.
const inviteCodeMinLength = 16

type Config struct {
	Address     string // where the API listens
	DatabaseURL string
	API         api.Config
}

// Load reads the settings. In development everything but the database password has a default.
func Load(development bool) (Config, error) {
	c := Config{
		Address:     ":" + setting("PORT", "8080"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		API: api.Config{Passkeys: api.PasskeySettings{
			Domain: os.Getenv("FITTRACK_DOMAIN"),
			Name:   "FitTrack",
		}, InviteCode: strings.TrimSpace(os.Getenv(InviteCodeKey))},
	}
	origins := os.Getenv("FITTRACK_ORIGINS")

	if development {
		// Only this computer can reach it: anyone can sign in as the test user here.
		c.Address = "localhost:" + setting("PORT", "5080")
		c.API.DevLogin = true
		if c.API.Passkeys.Domain == "" {
			c.API.Passkeys.Domain, origins = "localhost", "http://localhost:4200"
		}
		if c.DatabaseURL == "" {
			var err error
			if c.DatabaseURL, err = LocalDatabase("fittrack", "."); err != nil {
				return Config{}, err
			}
		}
	}
	for _, origin := range strings.Split(origins, ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			c.API.Passkeys.Origins = append(c.API.Passkeys.Origins, origin)
		}
	}
	if code := c.API.InviteCode; code != "" && len(code) < inviteCodeMinLength {
		return Config{}, fmt.Errorf("%s must have at least %d characters, so nobody can guess it", InviteCodeKey, inviteCodeMinLength)
	}
	if c.DatabaseURL == "" {
		return Config{}, errors.New("set DATABASE_URL, or start with -dev for development on this computer")
	}
	return c, nil
}

func setting(name, otherwise string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return otherwise
}

// LocalDatabase is the address of a database in the local Docker container.
func LocalDatabase(name, folder string) (string, error) {
	password := os.Getenv(PasswordKey)
	if password == "" {
		password = fromEnvFile(folder)
	}
	if password == "" {
		return "", errors.New("no local database password: copy .env.example to .env in the project root and set " + PasswordKey)
	}
	address := url.URL{Scheme: "postgres", User: url.UserPassword("fittrack", password), Host: "localhost:5433", Path: name}
	return address.String(), nil
}

// fromEnvFile finds the password in the nearest .env file, in this folder or one above it.
func fromEnvFile(folder string) string {
	folder, err := filepath.Abs(folder)
	if err != nil {
		return ""
	}
	for {
		if file, err := os.Open(filepath.Join(folder, ".env")); err == nil {
			defer file.Close()
			for lines := bufio.NewScanner(file); lines.Scan(); {
				if value, ok := strings.CutPrefix(strings.TrimSpace(lines.Text()), PasswordKey+"="); ok {
					return strings.TrimSpace(value)
				}
			}
			return ""
		}
		parent := filepath.Dir(folder)
		if parent == folder {
			return ""
		}
		folder = parent
	}
}
