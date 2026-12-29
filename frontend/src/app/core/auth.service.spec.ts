import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from './auth.service';
import { WebAuthn, defaultPasskeyName, fromBase64Url, toBase64Url } from './webauthn';

describe('AuthService passkeys', () => {
  const credential = { id: 'abc', rawId: 'abc', type: 'public-key', response: {}, clientExtensionResults: {} };
  let webAuthn: { supported: () => boolean; create: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };
  let http: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    webAuthn = { supported: () => true, create: vi.fn().mockResolvedValue(credential), get: vi.fn().mockResolvedValue(credential) };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: WebAuthn, useValue: webAuthn }],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => http.verify());

  const tick = () => new Promise((r) => setTimeout(r));

  it('signs in: options, then the browser, then the answer', async () => {
    const done = auth.signInWithPasskey();
    http.expectOne({ method: 'POST', url: '/api/auth/passkeys/login/options' }).flush({ challenge: 'xyz' });
    await tick();
    expect(webAuthn.get).toHaveBeenCalledWith({ challenge: 'xyz' });

    const login = http.expectOne({ method: 'POST', url: '/api/auth/passkeys/login' });
    expect(login.request.body).toEqual(credential);
    login.flush({ id: 'u1', displayName: 'Sam' });
    await done;

    expect(auth.user()).toEqual({ id: 'u1', displayName: 'Sam' });
  });

  it('signs up with the name and a device name for the passkey', async () => {
    const done = auth.signUpWithPasskey('Robin');
    const options = http.expectOne('/api/auth/passkeys/signup/options');
    expect(options.request.body).toEqual({ displayName: 'Robin' });
    options.flush({ challenge: 'xyz' });
    await tick();

    const signup = http.expectOne('/api/auth/passkeys/signup');
    expect(signup.request.body).toEqual({ credential, name: defaultPasskeyName() });
    signup.flush({ id: 'u2', displayName: 'Robin' });
    await done;

    expect(auth.isLoggedIn()).toBe(true);
  });

  it('sends the invite code along when there is one', async () => {
    const done = auth.signUpWithPasskey('Robin', 'the-code');
    const options = http.expectOne('/api/auth/passkeys/signup/options');
    expect(options.request.body).toEqual({ displayName: 'Robin', inviteCode: 'the-code' });
    options.flush({ challenge: 'xyz' });
    await tick();
    http.expectOne('/api/auth/passkeys/signup').flush({ id: 'u2', displayName: 'Robin' });
    await done;
  });

  it('does not sign in when the browser prompt is cancelled', async () => {
    webAuthn.get.mockRejectedValue(new DOMException('cancelled', 'NotAllowedError'));
    const done = auth.signInWithPasskey();
    http.expectOne('/api/auth/passkeys/login/options').flush({ challenge: 'xyz' });

    await expect(done).rejects.toThrow('cancelled');
    expect(auth.user()).toBeNull();
  });
});

describe('webauthn helpers', () => {
  it('round-trips base64url', () => {
    const bytes = new Uint8Array([0, 251, 255, 62, 63, 1]);
    const encoded = toBase64Url(bytes.buffer);
    expect(encoded).not.toMatch(/[+/=]/);
    expect([...new Uint8Array(fromBase64Url(encoded))]).toEqual([...bytes]);
  });

  it('names the passkey after the device and browser', () => {
    const windowsEdge =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0';
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

    expect(defaultPasskeyName(windowsEdge)).toBe('Windows · Edge');
    expect(defaultPasskeyName(iphone)).toBe('iPhone · Safari');
    expect(defaultPasskeyName('curl/8')).toBe('Passkey');
  });
});
