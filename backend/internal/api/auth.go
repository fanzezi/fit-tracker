package api

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

const (
	sessionCookie = "fittrack.auth"
	sessionLasts  = 14 * 24 * time.Hour
	testUserKey   = "dev:test-user"
)

// meResponse is the signed-in person: who they are, their details and how they want numbers shown.
type meResponse struct {
	ID           uuid.UUID        `json:"id"`
	DisplayName  string           `json:"displayName"`
	PhotoURL     *string          `json:"photoUrl"`
	HeightCm     *fit.Num         `json:"heightCm"`
	BirthDate    *fit.Date        `json:"birthDate"`
	WeightUnit   fit.WeightUnit   `json:"weightUnit"`
	DistanceUnit fit.DistanceUnit `json:"distanceUnit"`
	MemberSince  time.Time        `json:"memberSince"`
	SetupDone    bool             `json:"setupDone"` // false until the welcome setup is finished or skipped
	TourDone     bool             `json:"tourDone"`  // false until the feature tour is finished or skipped
	Appearance   fit.Appearance   `json:"appearance"`
}

func toMe(u *fit.User) meResponse {
	me := meResponse{
		ID: u.ID, DisplayName: u.DisplayName, HeightCm: u.HeightCm, BirthDate: u.BirthDate,
		WeightUnit: u.WeightUnit, DistanceUnit: u.DistanceUnit, MemberSince: u.CreatedAt,
		SetupDone: u.SetupDoneAt != nil, TourDone: u.TourDoneAt != nil, Appearance: u.Appearance,
	}
	if u.PhotoUpdatedAt != nil {
		// The version in the address makes browsers fetch a changed photo instead of a cached one.
		url := fmt.Sprintf("/api/profile/photo?v=%d", u.PhotoUpdatedAt.UnixMilli())
		me.PhotoURL = &url
	}
	return me
}

// answerMe answers with the user, after something about them changed.
func (c *call) answerMe(u *fit.User, err error) error {
	if err != nil {
		return err
	}
	return c.ok(toMe(u))
}

// authConfig tells the website which sign-in options to show.
func (a *API) authConfig(c *call) error {
	return c.ok(struct {
		PasskeysConfigured bool   `json:"passkeysConfigured"`
		DevLoginEnabled    bool   `json:"devLoginEnabled"`
		SignUp             string `json:"signUp"`
	}{a.passkeys != nil, a.config.DevLogin, a.signUpMode()})
}

// devLogin signs in as a fixed test user without a passkey. The route only exists in development.
func (a *API) devLogin(c *call) error {
	user, err := a.store.DevUser(c.Context(), testUserKey, "Test User")
	if err != nil {
		return err
	}
	if err := a.signIn(c, user.ID); err != nil {
		return err
	}
	return c.noContent()
}

func (a *API) me(c *call) error { return c.answerMe(a.store.User(c.Context(), c.user)) }

func (a *API) logout(c *call) error {
	if token, err := c.Cookie(sessionCookie); err == nil {
		if err := a.store.DeleteSession(c.Context(), tokenHash(token.Value)); err != nil {
			return err
		}
	}
	a.setCookie(c, sessionCookie, "", "/", http.SameSiteLaxMode, 0)
	return c.noContent()
}

// ---- The session ----

// The browser gets a random token in a cookie; the database keeps its hash with the user it belongs to.

func (a *API) signIn(c *call, user uuid.UUID) error {
	token := randomToken()
	if err := a.store.AddSession(c.Context(), tokenHash(token), user, time.Now().Add(sessionLasts)); err != nil {
		return err
	}
	a.setCookie(c, sessionCookie, token, "/", http.SameSiteLaxMode, sessionLasts)
	return nil
}

// signedInUser is who this browser is signed in as.
func (a *API) signedInUser(c *call) (uuid.UUID, error) {
	token, err := c.Cookie(sessionCookie)
	if err != nil {
		return uuid.Nil, refuse(http.StatusUnauthorized, "")
	}
	hash := tokenHash(token.Value)
	user, expires, err := a.store.Session(c.Context(), hash)
	if errors.Is(err, store.ErrNotFound) {
		a.setCookie(c, sessionCookie, "", "/", http.SameSiteLaxMode, 0)
		return uuid.Nil, refuse(http.StatusUnauthorized, "")
	}
	if err != nil {
		return uuid.Nil, err
	}
	// Someone who keeps coming back stays signed in: past halfway, the two weeks start again.
	if time.Until(expires) < sessionLasts/2 {
		if err := a.store.ExtendSession(c.Context(), hash, time.Now().Add(sessionLasts)); err != nil {
			return uuid.Nil, err
		}
		a.setCookie(c, sessionCookie, token.Value, "/", http.SameSiteLaxMode, sessionLasts)
	}
	return user, nil
}

func randomToken() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // never fails
	return base64.RawURLEncoding.EncodeToString(b)
}

func tokenHash(token string) []byte {
	hash := sha256.Sum256([]byte(token))
	return hash[:]
}

// setCookie sets a cookie that scripts can't read. lasts 0 removes it.
func (a *API) setCookie(c *call, name, value, path string, sameSite http.SameSite, lasts time.Duration) {
	cookie := &http.Cookie{
		Name: name, Value: value, Path: path, HttpOnly: true, SameSite: sameSite,
		// A site on https never sends it over plain http. Development runs on http://localhost.
		Secure: c.TLS != nil || a.config.Passkeys.onHTTPS(),
		MaxAge: int(lasts.Seconds()),
	}
	if lasts == 0 {
		cookie.MaxAge = -1
	}
	http.SetCookie(c.w, cookie)
}
