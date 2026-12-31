package api

import (
	"bytes"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"sync"

	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/garmin"
	"github.com/fanzezi/fit-tracker/backend/internal/secret"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

// GarminSettings let people connect their own Garmin. Everyone gives their own key; there is no shared one.
type GarminSettings struct {
	Box     *secret.Box // encrypts the keys; nil: nobody can connect Garmin
	Address string      // another Garmin, in tests
}

// garminClients keeps a client per person, as each holds a token that works for a day. Only in memory.
type garminClients struct {
	mu     sync.Mutex
	byUser map[uuid.UUID]garminClient
}

type garminClient struct {
	sealed []byte // the key it was made from: another one in the database means another client
	*garmin.Client
}

func (g GarminSettings) client(key string) *garmin.Client {
	if g.Address != "" {
		return garmin.NewAt(g.Address, key)
	}
	return garmin.New(key)
}

// garminClient asks Garmin for whoever is signed in, with their own key. ErrNotFound: they aren't connected.
// It reads the database every time, so disconnecting works at once everywhere.
func (a *API) garminClient(c *call) (*garmin.Client, error) {
	box := a.config.Garmin.Box
	if box == nil {
		return nil, store.ErrNotFound
	}
	sealed, err := a.store.GarminKey(c.Context(), c.user)
	if err != nil {
		return nil, err
	}
	a.garmin.mu.Lock()
	defer a.garmin.mu.Unlock()
	if known, ok := a.garmin.byUser[c.user]; ok && bytes.Equal(known.sealed, sealed) {
		return known.Client, nil
	}
	key, err := box.Open(sealed, garminOwner(c.user))
	if err != nil {
		slog.Warn("a Garmin key can't be decrypted; its owner has to connect again", "user", c.user)
		return nil, store.ErrNotFound
	}
	client := a.config.Garmin.client(key)
	a.garmin.byUser[c.user] = garminClient{sealed, client}
	return client, nil
}

// garminOwner ties an encrypted key to its account and purpose.
func garminOwner(user uuid.UUID) string { return "garmin:" + user.String() }

// forGarmin is a handler for people who connected Garmin.
func (a *API) forGarmin(h func(*call, *garmin.Client) error) handler {
	return func(c *call) error {
		client, err := a.garminClient(c)
		if errors.Is(err, store.ErrNotFound) {
			return refuse(http.StatusConflict, "Connect Garmin first.")
		}
		if err != nil {
			return err
		}
		return h(c, client)
	}
}

func (a *API) garminStatus(c *call) error {
	_, err := a.garminClient(c)
	connected := err == nil
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return err
	}
	_, on, err := a.store.GarminSyncSince(c.Context(), c.user)
	if err != nil {
		return err
	}
	// Never the key, not even a part of it.
	return c.ok(struct {
		Enabled   bool `json:"enabled"` // people can connect Garmin here
		Connected bool `json:"connected"`
		Automatic bool `json:"automatic"` // new runs are imported by themselves
	}{a.config.Garmin.Box != nil, connected, connected && on})
}

const garminKeyMaxLength = 4096

// connectGarmin saves your own Garmin key, after trying it.
func (a *API) connectGarmin(c *call) error {
	if a.config.Garmin.Box == nil {
		return store.ErrNotFound
	}
	var form struct{ Key string }
	if err := c.read(&form); err != nil {
		return err
	}
	key := strings.TrimSpace(form.Key)
	odd := func(r rune) bool { return r <= ' ' || r > '~' }
	if key == "" || len(key) > garminKeyMaxLength || strings.ContainsFunc(key, odd) {
		return invalidField("key", "Paste the whole key from Garmin Connect.")
	}
	_, err := a.config.Garmin.client(key).Activities(c.Context(), 0, 1)
	if errors.Is(err, garmin.ErrRefused) {
		return invalidField("key", "Garmin doesn't accept this key. Copy it again, or create a new one.")
	}
	if err != nil {
		return garminProblem(c, err)
	}
	if err := a.store.SaveGarminKey(c.Context(), c.user, a.config.Garmin.Box.Seal(key, garminOwner(c.user))); err != nil {
		return err
	}
	return c.noContent()
}

// disconnectGarmin deletes your key. Workouts you imported stay.
func (a *API) disconnectGarmin(c *call) error {
	if err := a.store.ForgetGarminKey(c.Context(), c.user); err != nil {
		return err
	}
	a.garmin.mu.Lock()
	delete(a.garmin.byUser, c.user)
	a.garmin.mu.Unlock()
	return c.noContent()
}
