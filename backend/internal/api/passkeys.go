package api

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

// Passkeys: sign up, sign in and manage them. Each one is two calls: ".../options" returns what the browser
// passes to navigator.credentials.create() or get(), then the second call sends back the browser's answer,
// which the server verifies.

// PasskeySettings is where passkeys may be used. A passkey only works on the domain it was created for.
type PasskeySettings struct {
	Domain  string   // the site's domain without scheme or port: "localhost", "fittrack.example.com"
	Origins []string // the full addresses the browser shows: "http://localhost:4200"
	Name    string
}

func (s PasskeySettings) Configured() bool { return s.Domain != "" && len(s.Origins) > 0 }

func (s PasskeySettings) onHTTPS() bool {
	return slices.ContainsFunc(s.Origins, func(o string) bool { return strings.HasPrefix(o, "https://") })
}

const (
	ceremonyCookie = "fittrack.webauthn"
	ceremonyLasts  = 5 * time.Minute
)

type ceremonyKind string

const (
	signingUp     ceremonyKind = "sign up"
	signingIn     ceremonyKind = "sign in"
	addingPasskey ceremonyKind = "add passkey"
)

// ceremony is what the server asked the browser for.
type ceremony struct {
	session webauthn.SessionData // holds the challenge the answer must sign
	user    passkeyUser          // without its keys
}

func newPasskeys(s PasskeySettings) (*webauthn.WebAuthn, error) {
	w, err := webauthn.New(&webauthn.Config{RPID: s.Domain, RPDisplayName: s.Name, RPOrigins: s.Origins})
	if err != nil {
		return nil, fmt.Errorf("passkey settings: %w", err)
	}
	return w, nil
}

// begin keeps the request for five minutes, under a random token that only this browser gets (in a cookie).
// It is in the database, since another copy of the API may get the answer.
func (a *API) begin(c *call, kind ceremonyKind, session *webauthn.SessionData, user passkeyUser) error {
	data, err := json.Marshal(session)
	if err != nil {
		return err
	}
	token := randomToken()
	request := store.PasskeyRequest{Kind: string(kind), Session: data, UserID: user.id, UserName: user.name}
	if err := a.store.AddPasskeyRequest(c.Context(), tokenHash(token), request, time.Now().Add(ceremonyLasts)); err != nil {
		return err
	}
	a.setCookie(c, ceremonyCookie, token, "/api", http.SameSiteStrictMode, ceremonyLasts)
	return nil
}

// take returns the waiting request of this kind. It can be answered once: taking it removes it.
func (a *API) take(c *call, kind ceremonyKind) (ceremony, error) {
	expired := refuse(http.StatusBadRequest, "That took too long or was already used. Please try again.")
	cookie, err := c.Cookie(ceremonyCookie)
	if err != nil {
		return ceremony{}, expired
	}
	a.setCookie(c, ceremonyCookie, "", "/api", http.SameSiteStrictMode, 0)

	request, err := a.store.TakePasskeyRequest(c.Context(), tokenHash(cookie.Value), string(kind))
	if errors.Is(err, store.ErrNotFound) {
		return ceremony{}, expired
	}
	if err != nil {
		return ceremony{}, err
	}
	asked := ceremony{user: passkeyUser{id: request.UserID, name: request.UserName}}
	return asked, json.Unmarshal(request.Session, &asked.session)
}

func notVerified() error {
	return refuse(http.StatusBadRequest, "The passkey could not be verified. Please try again.")
}

func (a *API) needPasskeys() error {
	if a.passkeys == nil {
		return refuse(http.StatusServiceUnavailable,
			"Passkeys are not configured. Set FITTRACK_DOMAIN and FITTRACK_ORIGINS (see README.md).")
	}
	return nil
}

// passkeyUser is a user the way the passkey library wants to see one.
type passkeyUser struct {
	id   uuid.UUID
	name string
	keys []webauthn.Credential
}

func (u passkeyUser) WebAuthnID() []byte                         { return userHandle(u.id) }
func (u passkeyUser) WebAuthnName() string                       { return u.name }
func (u passkeyUser) WebAuthnDisplayName() string                { return u.name }
func (u passkeyUser) WebAuthnCredentials() []webauthn.Credential { return u.keys }

// userHandle is the user id as passkeys carry it: random, and it says nothing about the person. The first
// three parts are back to front, because the .NET version that made the first passkeys wrote ids that way.
func userHandle(id uuid.UUID) []byte {
	b := id[:]
	return []byte{b[3], b[2], b[1], b[0], b[5], b[4], b[7], b[6], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]}
}

type passkeyResponse struct {
	ID         uuid.UUID  `json:"id"`
	Name       string     `json:"name"`
	IsBackedUp bool       `json:"isBackedUp"`
	CreatedAt  time.Time  `json:"createdAt"`
	LastUsedAt *time.Time `json:"lastUsedAt"`
}

func toPasskeyResponse(p fit.Passkey) passkeyResponse {
	return passkeyResponse{p.ID, p.Name, p.IsBackedUp, p.CreatedAt, p.LastUsedAt}
}

// ---- Sign up ----

// signUpMode tells the website whether new people can join: "open", "invite" (with a code) or "closed".
// Without a code only development is open, so forgetting it never lets strangers in.
func (a *API) signUpMode() string {
	switch {
	case a.config.InviteCode != "":
		return "invite"
	case a.config.DevLogin:
		return "open"
	default:
		return "closed"
	}
}

func (a *API) mayJoin(code string) error {
	switch a.signUpMode() {
	case "open":
		return nil
	case "closed":
		return refuse(http.StatusForbidden, "FitTrack isn't taking new accounts right now.")
	}
	// Comparing hashes takes equally long for every wrong code, so timing gives nothing away.
	if subtle.ConstantTimeCompare(tokenHash(strings.TrimSpace(code)), tokenHash(a.config.InviteCode)) != 1 {
		return refuse(http.StatusForbidden, "That invite code isn't right. Check it and try again.")
	}
	return nil
}

func (a *API) signUpOptions(c *call) error {
	if err := a.needPasskeys(); err != nil {
		return err
	}
	var form struct{ DisplayName, InviteCode string }
	if err := c.read(&form); err != nil {
		return err
	}
	name := strings.TrimSpace(form.DisplayName)
	if name == "" || fit.Length(name) > fit.DisplayNameMaxLength {
		return invalidField("displayName", fmt.Sprintf("Enter a name of 1–%d characters.", fit.DisplayNameMaxLength))
	}
	// Only here: the second call needs what this one leaves behind.
	if err := a.mayJoin(form.InviteCode); err != nil {
		return err
	}
	// The account is only created once the passkey is verified, with this id.
	return a.askForNewPasskey(c, signingUp, passkeyUser{id: fit.NewID(), name: name})
}

func (a *API) signUp(c *call) error {
	if err := a.needPasskeys(); err != nil {
		return err
	}
	passkey, user, err := a.newPasskey(c, signingUp, nil)
	if err != nil {
		return err
	}
	now := fit.Now()
	account := &fit.User{ID: user.id, DisplayName: user.name, Appearance: fit.DefaultAppearance(), CreatedAt: now, LastLoginAt: now}
	err = a.store.InTx(c.Context(), func(tx *store.Store) error {
		if err := tx.AddUser(c.Context(), account); err != nil {
			return err
		}
		return tx.AddPasskey(c.Context(), passkey)
	})
	if store.IsDuplicate(err) {
		return notVerified()
	}
	if err != nil {
		return err
	}
	if err := a.signIn(c, account.ID); err != nil {
		return err
	}
	return c.ok(toMe(account))
}

// askForNewPasskey answers with what navigator.credentials.create() needs.
func (a *API) askForNewPasskey(c *call, kind ceremonyKind, user passkeyUser) error {
	// Tells the browser which passkeys the account already has, so the same device isn't added twice.
	exclude := make([]protocol.CredentialDescriptor, len(user.keys))
	for i, key := range user.keys {
		exclude[i] = protocol.CredentialDescriptor{Type: protocol.PublicKeyCredentialType, CredentialID: key.ID}
	}
	required := true
	options, session, err := a.passkeys.BeginRegistration(user,
		webauthn.WithAuthenticatorSelection(protocol.AuthenticatorSelection{
			// A discoverable credential (a real passkey): sign-in needs no user name.
			ResidentKey:        protocol.ResidentKeyRequirementRequired,
			RequireResidentKey: &required,
			UserVerification:   protocol.VerificationPreferred,
		}),
		webauthn.WithConveyancePreference(protocol.PreferNoAttestation),
		webauthn.WithExclusions(exclude))
	if err != nil {
		return err
	}
	if err := a.begin(c, kind, session, user); err != nil {
		return err
	}
	return c.ok(options.Response)
}

// newPasskey verifies the browser's answer to askForNewPasskey. owner is who must have asked, if anyone.
func (a *API) newPasskey(c *call, kind ceremonyKind, owner *uuid.UUID) (*fit.Passkey, passkeyUser, error) {
	var form struct {
		Credential json.RawMessage
		Name       string
	}
	if err := c.read(&form); err != nil {
		return nil, passkeyUser{}, err
	}
	asked, err := a.take(c, kind)
	if err != nil {
		return nil, passkeyUser{}, err
	}
	if owner != nil && *owner != asked.user.id {
		return nil, passkeyUser{}, refuse(http.StatusBadRequest, "That took too long or was already used. Please try again.")
	}

	answer, err := protocol.ParseCredentialCreationResponseBytes(form.Credential)
	if err != nil {
		return nil, passkeyUser{}, notVerified()
	}
	key, err := a.passkeys.CreateCredential(asked.user, asked.session, answer)
	if err != nil {
		return nil, passkeyUser{}, notVerified()
	}

	name := fit.Shorten(strings.TrimSpace(form.Name), fit.PasskeyNameMaxLength)
	if name == "" {
		name = "Passkey"
	}
	transports := make([]string, len(key.Transport))
	for i, t := range key.Transport {
		transports[i] = string(t)
	}
	return &fit.Passkey{
		ID: fit.NewID(), UserID: asked.user.id, CredentialID: key.ID, PublicKey: key.PublicKey,
		SignCount: key.Authenticator.SignCount, Transports: transports, Name: name,
		IsBackedUp: key.Flags.BackupState, CreatedAt: fit.Now(),
	}, asked.user, nil
}

// ---- Sign in ----

func (a *API) loginOptions(c *call) error {
	if err := a.needPasskeys(); err != nil {
		return err
	}
	// No list of allowed passkeys: the browser offers every one it has for this site.
	options, session, err := a.passkeys.BeginDiscoverableLogin(webauthn.WithUserVerification(protocol.VerificationPreferred))
	if err != nil {
		return err
	}
	if err := a.begin(c, signingIn, session, passkeyUser{}); err != nil {
		return err
	}
	return c.ok(options.Response)
}

func (a *API) login(c *call) error {
	if err := a.needPasskeys(); err != nil {
		return err
	}
	var body json.RawMessage
	if err := c.read(&body); err != nil {
		return err
	}
	asked, err := a.take(c, signingIn)
	if err != nil {
		return err
	}
	answer, err := protocol.ParseCredentialRequestResponseBytes(body)
	if err != nil {
		return notVerified()
	}

	passkey, err := a.store.PasskeyByCredential(c.Context(), answer.RawID)
	if errors.Is(err, store.ErrNotFound) {
		return refuse(http.StatusUnauthorized, "This passkey isn't linked to a FitTrack account. It may have been removed.")
	}
	if err != nil {
		return err
	}
	stored := webauthn.Credential{ID: passkey.CredentialID, PublicKey: passkey.PublicKey}
	stored.Authenticator.SignCount = passkey.SignCount
	// Whether a passkey can be backed up isn't stored, so there is nothing to compare it with.
	stored.Flags.BackupEligible = answer.Response.AuthenticatorData.Flags.HasBackupEligible()

	// The browser says which account the passkey belongs to; the library checks it against this user's handle.
	owner := func(_, _ []byte) (webauthn.User, error) {
		return passkeyUser{id: passkey.UserID, keys: []webauthn.Credential{stored}}, nil
	}
	used, err := a.passkeys.ValidateDiscoverableLogin(owner, asked.session, answer)
	if err != nil || used.Authenticator.CloneWarning { // a counter that goes back means a copied key
		return notVerified()
	}

	passkey.SignCount, passkey.IsBackedUp = used.Authenticator.SignCount, used.Flags.BackupState
	user, err := a.store.PasskeyUsed(c.Context(), &passkey)
	if err != nil {
		return err
	}
	if err := a.signIn(c, user.ID); err != nil {
		return err
	}
	return c.ok(toMe(user))
}

// ---- Your passkeys ----

func (a *API) listPasskeys(c *call) error {
	if err := a.needPasskeys(); err != nil {
		return err
	}
	keys, err := a.store.Passkeys(c.Context(), c.user)
	if err != nil {
		return err
	}
	list := make([]passkeyResponse, len(keys))
	for i, key := range keys {
		list[i] = toPasskeyResponse(key)
	}
	return c.ok(list)
}

func (a *API) addPasskeyOptions(c *call) error {
	if err := a.needPasskeys(); err != nil {
		return err
	}
	user, err := a.store.User(c.Context(), c.user)
	if err != nil {
		return err
	}
	keys, err := a.store.Passkeys(c.Context(), c.user)
	if err != nil {
		return err
	}
	owner := passkeyUser{id: user.ID, name: user.DisplayName}
	for _, key := range keys {
		owner.keys = append(owner.keys, webauthn.Credential{ID: key.CredentialID})
	}
	return a.askForNewPasskey(c, addingPasskey, owner)
}

func (a *API) addPasskey(c *call) error {
	if err := a.needPasskeys(); err != nil {
		return err
	}
	passkey, _, err := a.newPasskey(c, addingPasskey, &c.user)
	if err != nil {
		return err
	}
	err = a.store.AddPasskey(c.Context(), passkey)
	if store.IsDuplicate(err) {
		return notVerified()
	}
	if err != nil {
		return err
	}
	return c.created("/api/account/passkeys/"+passkey.ID.String(), toPasskeyResponse(*passkey))
}

func (a *API) deletePasskey(c *call) error {
	if err := a.needPasskeys(); err != nil {
		return err
	}
	id, err := c.id()
	if err != nil {
		return err
	}
	err = a.store.InTx(c.Context(), func(tx *store.Store) error {
		// One at a time, so deleting two at the same moment can't remove the last one.
		if err := tx.LockUser(c.Context(), c.user); err != nil {
			return err
		}
		keys, err := tx.Passkeys(c.Context(), c.user)
		if err != nil {
			return err
		}
		if !slices.ContainsFunc(keys, func(p fit.Passkey) bool { return p.ID == id }) {
			return store.ErrNotFound
		}
		if len(keys) == 1 {
			return refuse(http.StatusConflict, "This is your only passkey. Add another one first, or you couldn't sign in again.")
		}
		return tx.DeletePasskey(c.Context(), c.user, id)
	})
	if err != nil {
		return err
	}
	return c.noContent()
}
