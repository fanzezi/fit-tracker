package api_test

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/fxamacker/cbor/v2"

	"github.com/fanzezi/fit-tracker/backend/internal/api"
)

// device makes and uses a passkey, like a phone or laptop would, so the tests need no real one.
type device struct {
	t      *testing.T
	key    *ecdsa.PrivateKey
	id     []byte
	handle string // the user's id, as it got it when the passkey was made
	used   uint32
}

func newDevice(t *testing.T) *device {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	id := make([]byte, 16)
	_, _ = rand.Read(id)
	return &device{t: t, key: key, id: id}
}

func encoded(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func (d *device) clientData(kind, challenge, from string) []byte {
	data, err := json.Marshal(object{"type": kind, "challenge": challenge, "origin": from, "crossOrigin": false})
	if err != nil {
		d.t.Fatal(err)
	}
	return data
}

// authenticatorData says which site it is for, that the user was there (1) and was verified (4), and how often it was used.
func (d *device) authenticatorData(flags byte) []byte {
	d.used++
	site := sha256.Sum256([]byte("localhost"))
	return binary.BigEndian.AppendUint32(append(site[:], flags|1|4), d.used)
}

func (d *device) credential(response object) object {
	return object{"id": encoded(d.id), "rawId": encoded(d.id), "type": "public-key", "response": response, "clientExtensionResults": object{}}
}

// create answers a request for a new passkey.
func (d *device) create(options *answer, from string) object {
	d.t.Helper()
	d.handle = options.text("user", "id")
	point, err := d.key.PublicKey.Bytes() // 4, then x and y
	if err != nil {
		d.t.Fatal(err)
	}
	public, err := cbor.Marshal(map[int]any{1: 2, 3: -7, -1: 1, -2: point[1:33], -3: point[33:]})
	if err != nil {
		d.t.Fatal(err)
	}
	data := append(d.authenticatorData(0x40), make([]byte, 16)...)
	data = append(append(append(data, 0, byte(len(d.id))), d.id...), public...)
	attestation, err := cbor.Marshal(object{"fmt": "none", "attStmt": object{}, "authData": data})
	if err != nil {
		d.t.Fatal(err)
	}
	return d.credential(object{
		"clientDataJSON":    encoded(d.clientData("webauthn.create", options.text("challenge"), from)),
		"attestationObject": encoded(attestation), "transports": []string{"internal"},
	})
}

// get answers a request to sign in.
func (d *device) get(options *answer) object {
	d.t.Helper()
	client, data := d.clientData("webauthn.get", options.text("challenge"), origin), d.authenticatorData(0)
	clientHash := sha256.Sum256(client)
	signed := sha256.Sum256(append(append([]byte{}, data...), clientHash[:]...))
	signature, err := ecdsa.SignASN1(rand.Reader, d.key, signed[:])
	if err != nil {
		d.t.Fatal(err)
	}
	return d.credential(object{
		"clientDataJSON": encoded(client), "authenticatorData": encoded(data), "signature": encoded(signature), "userHandle": d.handle,
	})
}

const (
	signUpPath = "/api/auth/passkeys/signup"
	loginPath  = "/api/auth/passkeys/login"
	keysPath   = "/api/account/passkeys"
)

// signUp makes an account with a new passkey; the browser ends up signed in.
func (b *browser) signUp(name string) *device {
	b.t.Helper()
	d := newDevice(b.t)
	options := b.do("POST", signUpPath+"/options", object{"displayName": name}).is(http.StatusOK)
	b.do("POST", signUpPath, object{"credential": d.create(options, origin), "name": "Test phone"}).is(http.StatusOK)
	return d
}

func (b *browser) signIn(d *device) *answer {
	b.t.Helper()
	return b.do("POST", loginPath, d.get(b.do("POST", loginPath+"/options", nil).is(http.StatusOK)))
}

func TestSignUpAndSignInAgain(t *testing.T) {
	t.Parallel()
	b := newBrowser(t)
	d := b.signUp("  Robin  ")
	b.get("/api/auth/me").has(`["Robin",false,false,null]`, "displayName", "setupDone", "tourDone", "photoUrl")
	same(t, "passkeys", each(b.get(keysPath).list(), "name"), `["Test phone"]`)

	b.do("POST", "/api/auth/logout", nil).is(http.StatusNoContent)
	b.do("GET", "/api/auth/me", nil).is(http.StatusUnauthorized)

	other := newBrowser(t) // so nothing is left over from the sign-up
	other.signIn(d).is(http.StatusOK)
	other.get("/api/auth/me").has(`["Robin"]`, "displayName")
	if other.get(keysPath).at(0, "lastUsedAt") == nil {
		t.Error("the passkey was just used")
	}
}

func TestSignUpNeedsAName(t *testing.T) {
	t.Parallel()
	for _, name := range []string{"", "   ", strings.Repeat("x", 101)} {
		newBrowser(t).do("POST", signUpPath+"/options", object{"displayName": name}).complains("displayName")
	}
}

func TestWrongPasskeysDoNotSignIn(t *testing.T) {
	t.Parallel()
	b := newBrowser(t)
	d := b.signUp("Alex")
	thief := newDevice(t)
	thief.id, thief.handle = d.id, d.handle // the right passkey, but signed with another key

	other := newBrowser(t)
	other.signIn(thief).is(http.StatusBadRequest)
	unknown := newDevice(t)
	unknown.handle = d.handle
	other.signIn(unknown).is(http.StatusUnauthorized)

	// An answer to another browser's request.
	options := newBrowser(t).do("POST", loginPath+"/options", nil).is(http.StatusOK)
	other.do("POST", loginPath, d.get(options)).is(http.StatusBadRequest)

	// A copied passkey: it was used less often than the one we know.
	d.used = 0
	if status := other.signIn(d).Status; status != http.StatusBadRequest {
		t.Errorf("a counter that went back gave %d", status)
	}
	other.do("GET", "/api/auth/me", nil).is(http.StatusUnauthorized)
}

func TestAPasskeyForAnotherSiteIsRefused(t *testing.T) {
	t.Parallel()
	b := newBrowser(t)
	options := b.do("POST", signUpPath+"/options", object{"displayName": "Eve"}).is(http.StatusOK)
	b.do("POST", signUpPath, object{"credential": newDevice(t).create(options, "https://evil.example")}).is(http.StatusBadRequest)
	b.do("GET", "/api/auth/me", nil).is(http.StatusUnauthorized)
}

func TestEachRequestCanBeAnsweredOnlyOnce(t *testing.T) {
	t.Parallel()
	b := newBrowser(t)
	options := b.do("POST", signUpPath+"/options", object{"displayName": "Kim"}).is(http.StatusOK)
	reply := object{"credential": newDevice(t).create(options, origin)}
	b.do("POST", signUpPath, reply).is(http.StatusOK)
	b.do("POST", signUpPath, reply).is(http.StatusBadRequest).contains("took too long")
}

func TestARequestExpires(t *testing.T) {
	t.Parallel()
	b := newBrowser(t)
	options := b.do("POST", signUpPath+"/options", object{"displayName": "Slow"}).is(http.StatusOK)
	change(t, `UPDATE passkey_requests SET "ExpiresAt" = now() - interval '1 second' WHERE "UserName" = 'Slow'`)
	b.do("POST", signUpPath, object{"credential": newDevice(t).create(options, origin)}).is(http.StatusBadRequest).contains("took too long")
}

// startAnother starts one more copy of the API on the same database, as a host may do when it is busy.
func startAnother(t *testing.T, settings api.Config) *httptest.Server {
	t.Helper()
	settings.Passkeys = api.PasskeySettings{Domain: "localhost", Name: "FitTrack", Origins: []string{origin}}
	handler, err := api.New(opened, settings)
	if err != nil {
		t.Fatal(err)
	}
	s := httptest.NewServer(handler)
	t.Cleanup(s.Close)
	return s
}

func TestAnotherCopyOfTheAPICanAnswer(t *testing.T) {
	t.Parallel()
	b := newBrowser(t)
	b.address = startAnother(t, api.Config{DevLogin: true}).URL
	options := b.do("POST", signUpPath+"/options", object{"displayName": "Traveller"}).is(http.StatusOK)
	b.address = startAnother(t, api.Config{DevLogin: true}).URL
	b.do("POST", signUpPath, object{"credential": newDevice(t).create(options, origin)}).is(http.StatusOK)
	b.get("/api/auth/me").has(`["Traveller"]`, "displayName")
}

func TestSigningUpNeedsTheInviteCode(t *testing.T) {
	t.Parallel()
	const code = "a-pretend-invite-code"
	b := newBrowser(t)
	b.address = startAnother(t, api.Config{InviteCode: code}).URL
	b.get("/api/auth/config").has(`["invite"]`, "signUp")
	ask := func(given string) *answer {
		return b.do("POST", signUpPath+"/options", object{"displayName": "Guest", "inviteCode": given})
	}
	for _, wrong := range []string{"", "wrong", code + "x", strings.ToUpper(code)} {
		if reply := ask(wrong).is(http.StatusForbidden).contains("invite code"); reply.Header.Get("Set-Cookie") != "" {
			t.Errorf("%q got a request to answer", wrong)
		}
	}
	options := ask(" " + code + " ").is(http.StatusOK)
	d := newDevice(t)
	b.do("POST", signUpPath, object{"credential": d.create(options, origin)}).is(http.StatusOK)

	// A request to sign in can't be used to sign up instead, which would go around the code.
	sneaky := newBrowser(t)
	sneaky.address = b.address
	login := sneaky.do("POST", loginPath+"/options", nil).is(http.StatusOK)
	reply := object{"challenge": login.text("challenge"), "user": object{"id": d.handle}}
	body, err := json.Marshal(reply)
	if err != nil {
		t.Fatal(err)
	}
	forged := newDevice(t).create(&answer{t: t, Body: body}, origin)
	sneaky.do("POST", signUpPath, object{"credential": forged}).is(http.StatusBadRequest)

	// No code set: nobody can join, whatever they send. People who have an account can still sign in.
	b = newBrowser(t)
	b.address = startAnother(t, api.Config{}).URL
	for _, given := range []string{"", code} {
		ask(given).is(http.StatusForbidden).contains("new accounts")
	}
	b.signIn(d).is(http.StatusOK)
}

func TestAddAndRemovePasskeys(t *testing.T) {
	t.Parallel()
	b, laptop := newUser(t, "Jo"), newDevice(t)
	options := b.do("POST", keysPath+"/options", nil).is(http.StatusOK)
	if n := len(options.list("excludeCredentials")); n != 1 {
		t.Errorf("%d passkeys to leave out, expected the one there is", n)
	}
	// Browsers only accept algorithms as numbers; -7 is ES256.
	find(t, options.list("pubKeyCredParams"), "alg", -7.0)
	b.do("POST", keysPath, object{"credential": laptop.create(options, origin), "name": "Laptop"}).is(http.StatusCreated)

	other := newBrowser(t) // the new one signs in to the same account
	other.signIn(laptop).is(http.StatusOK)
	other.get("/api/auth/me").has(`["Jo"]`, "displayName")

	keys := b.get(keysPath).list()
	same(t, "passkeys", each(keys, "name"), `["Test phone","Laptop"]`)
	newUser(t, "Stranger").do("DELETE", keysPath+"/"+keys[0]["id"].(string), nil).is(http.StatusNotFound)
	b.do("DELETE", keysPath+"/"+keys[0]["id"].(string), nil).is(http.StatusNoContent)
	b.do("DELETE", keysPath+"/"+keys[1]["id"].(string), nil).is(http.StatusConflict).contains("only passkey")
}

// ---- Staying signed in ----

func (b *browser) cookie(name string) string {
	address, err := url.Parse(server.URL)
	if err != nil {
		b.t.Fatal(err)
	}
	for _, c := range b.http.Jar.Cookies(address) {
		if c.Name == name {
			return c.Value
		}
	}
	return ""
}

func TestSessions(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Session")
	token := b.cookie("fittrack.auth")
	hash := sha256.Sum256([]byte(token))
	hoursLeft := func() float64 {
		return query[float64](t, `SELECT extract(epoch FROM "ExpiresAt" - now())::float8 / 3600 FROM login_sessions WHERE "TokenHash" = $1`, hash[:])
	}
	if left := hoursLeft(); left < 13*24 || left > 14*24 {
		t.Errorf("a new session lasts %.0f hours", left)
	}
	// Past halfway, coming back starts the two weeks again.
	change(t, `UPDATE login_sessions SET "ExpiresAt" = now() + interval '6 days' WHERE "TokenHash" = $1`, hash[:])
	if b.get("/api/auth/me").Header.Get("Set-Cookie") == "" || hoursLeft() < 13*24 {
		t.Error("the session was not extended")
	}
	change(t, `UPDATE login_sessions SET "ExpiresAt" = now() - interval '1 second' WHERE "TokenHash" = $1`, hash[:])
	b.do("GET", "/api/auth/me", nil).is(http.StatusUnauthorized)
}

func TestLoggingOutEndsTheSessionOnTheServer(t *testing.T) {
	t.Parallel()
	b := newUser(t, "Leaver")
	token := b.cookie("fittrack.auth")
	b.do("POST", "/api/auth/logout", nil).is(http.StatusNoContent)
	request, err := http.NewRequest("GET", server.URL+"/api/auth/me", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.AddCookie(&http.Cookie{Name: "fittrack.auth", Value: token}) // someone kept the old cookie
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusUnauthorized {
		t.Errorf("the old cookie still works: %d", response.StatusCode)
	}
}

// ---- The test login ----

func TestDevLogin(t *testing.T) {
	t.Parallel()
	b := newBrowser(t)
	b.get("/api/auth/config").has(`[true,true,"open"]`, "passkeysConfigured", "devLoginEnabled", "signUp")
	b.do("POST", "/api/auth/dev-login", nil).is(http.StatusNoContent)
	// The test user can add a passkey too, with a default name.
	options := b.do("POST", keysPath+"/options", nil).is(http.StatusOK)
	b.do("POST", keysPath, object{"credential": newDevice(t).create(options, origin)}).is(http.StatusCreated).has(`["Passkey"]`, "name")
}

func TestProductionHasNoDevLogin(t *testing.T) {
	t.Parallel()
	send := func(settings api.Config, method, path string) *httptest.ResponseRecorder {
		handler, err := api.New(opened, settings)
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequestWithContext(context.Background(), method, path, nil))
		return w
	}
	none := api.Config{}
	if w := send(none, "POST", "/api/auth/dev-login"); w.Code != http.StatusNotFound {
		t.Errorf("dev-login gave %d", w.Code)
	}
	if w := send(none, "GET", "/api/auth/config"); strings.Contains(w.Body.String(), "true") || !strings.Contains(w.Body.String(), `"signUp":"closed"`) {
		t.Errorf("got %s", w.Body)
	}
	if w := send(none, "POST", loginPath+"/options"); w.Code != http.StatusServiceUnavailable {
		t.Errorf("passkeys without settings gave %d", w.Code)
	}
	// On https, cookies are never sent over plain http.
	secure := api.Config{Passkeys: api.PasskeySettings{Domain: "fit.example", Name: "FitTrack", Origins: []string{"https://fit.example"}}}
	if cookie := send(secure, "POST", loginPath+"/options").Header().Get("Set-Cookie"); !strings.Contains(cookie, "Secure") || !strings.Contains(cookie, "HttpOnly") {
		t.Errorf("cookie %q", cookie)
	}
}
