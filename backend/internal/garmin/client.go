// Package garmin reads your activities from Garmin Connect, with a personal API key. It only reads.
//
// Garmin's documentation: https://developer.garmin.com/gc-developer-program/personal/personal-api/
package garmin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
)

const (
	garminAddress = "https://personal.connectapi.garmin.com"
	tokenPath     = "/personalapitoken-service/personal-api/personal-api-key/token"
	searchPath    = "/activitylist-service/activities/search/activities"

	maxAnswer = 10 << 20
	maxPerDay = 99 // what Garmin gives at most when you don't say

	// tokenLasts is a bit less than the 24 hours Garmin gives, so a token never ends halfway.
	tokenLasts = 23 * time.Hour
)

var (
	// ErrRefused is when Garmin doesn't take the key: it is wrong, expired or deleted.
	ErrRefused = errors.New("garmin refused the key")
	// ErrBusy is when we asked Garmin too much.
	ErrBusy = errors.New("garmin wants us to slow down")
	// ErrNotFound is when the activity isn't there (any more).
	ErrNotFound = errors.New("no such activity at garmin")
)

// Client asks Garmin for the activities of the person the key belongs to.
type Client struct {
	address, key string
	http         *http.Client

	mu      sync.Mutex
	token   string // made from the key, and used for everything else
	expires time.Time
}

func New(key string) *Client { return NewAt(garminAddress, key) }

// NewAt talks to another address: a pretend Garmin, in tests.
func NewAt(address, key string) *Client {
	return &Client{address: address, key: key, http: &http.Client{
		Timeout: 20 * time.Second,
		// Never follow a redirect: the key must only go to Garmin's own address.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// Activities are the latest ones, newest first, leaving out the first skip.
func (c *Client) Activities(ctx context.Context, skip, limit int) ([]Activity, error) {
	return c.search(ctx, url.Values{"start": {strconv.Itoa(skip)}, "limit": {strconv.Itoa(limit)}})
}

// Activity finds one activity on the day it was done.
func (c *Client) Activity(ctx context.Context, id int64, day fit.Date) (*Activity, error) {
	list, err := c.search(ctx, url.Values{
		"startDate": {day.String()}, "endDate": {day.String()}, "limit": {strconv.Itoa(maxPerDay)},
	})
	if err != nil {
		return nil, err
	}
	for _, a := range list {
		if a.ID == id {
			return &a, nil
		}
	}
	return nil, ErrNotFound
}

func (c *Client) search(ctx context.Context, query url.Values) ([]Activity, error) {
	token, err := c.accessToken(ctx, "")
	if err != nil {
		return nil, err
	}
	address := c.address + searchPath + "?" + query.Encode()
	body, err := c.send(ctx, http.MethodGet, address, "Bearer "+token)
	if errors.Is(err, ErrRefused) { // the token may have ended early: try once with a new one
		if token, err = c.accessToken(ctx, token); err != nil {
			return nil, err
		}
		body, err = c.send(ctx, http.MethodGet, address, "Bearer "+token)
	}
	if err != nil {
		return nil, err
	}
	var list []Activity
	if err := json.Unmarshal(body, &list); err != nil {
		return nil, fmt.Errorf("garmin's activities look different than expected: %w", err)
	}
	return list, nil
}

// accessToken trades the key for a token, or gives the one we have. refused is a token that doesn't work.
func (c *Client) accessToken(ctx context.Context, refused string) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.token != "" && c.token != refused && time.Now().Before(c.expires) {
		return c.token, nil
	}
	body, err := c.send(ctx, http.MethodPost, c.address+tokenPath, "ApiKey "+c.key)
	if err != nil {
		return "", err
	}
	token, err := readToken(body)
	if err != nil {
		return "", err
	}
	c.token, c.expires = token, time.Now().Add(tokenLasts)
	return token, nil
}

// readToken: the documentation doesn't show this answer, so it takes the usual names, or the bare token.
// Errors never contain the answer itself, as it may hold the token.
func readToken(body []byte) (string, error) {
	var fields map[string]any
	if json.Unmarshal(body, &fields) == nil {
		for _, name := range []string{"access_token", "accessToken", "token"} {
			if token, ok := fields[name].(string); ok && token != "" {
				return token, nil
			}
		}
		return "", errors.New("garmin's answer has no token in it")
	}
	token := strings.Trim(strings.TrimSpace(string(body)), `"`)
	if token == "" || strings.ContainsAny(token, " <>\r\n") {
		return "", errors.New("garmin's answer isn't a token")
	}
	return token, nil
}

func (c *Client) send(ctx context.Context, method, address, authorization string) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, method, address, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Authorization", authorization)
	request.Header.Set("Accept", "*/*") // Garmin answers 406 to a token request that only takes JSON
	answer, err := c.http.Do(request)
	if err != nil {
		return nil, err
	}
	defer answer.Body.Close()
	switch answer.StatusCode {
	case http.StatusOK, http.StatusCreated:
		return io.ReadAll(io.LimitReader(answer.Body, maxAnswer))
	case http.StatusUnauthorized, http.StatusForbidden:
		return nil, ErrRefused
	case http.StatusTooManyRequests:
		return nil, ErrBusy
	default:
		return nil, fmt.Errorf("garmin answered %s", answer.Status)
	}
}
