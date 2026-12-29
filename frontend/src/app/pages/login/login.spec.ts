import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthConfig, AuthService } from '../../core/auth.service';
import { LoginPage } from './login';

describe('LoginPage', () => {
  async function render(config: AuthConfig, supported = true) {
    const auth = {
      getConfig: vi.fn().mockResolvedValue(config),
      passkeysSupported: vi.fn().mockReturnValue(supported),
      signInWithPasskey: vi.fn().mockResolvedValue(undefined),
      signUpWithPasskey: vi.fn().mockResolvedValue(undefined),
      loginAsTestUser: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(LoginPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, auth, el, navigate, settle };
  }

  const both: AuthConfig = { passkeysConfigured: true, devLoginEnabled: true, signUp: 'open' };

  it('offers passkey sign-in and the test user in development', async () => {
    const { el } = await render(both);

    expect(el.querySelector('.passkey-button')?.textContent).toContain('Sign in with a passkey');
    expect(el.querySelector('.dev-button')?.textContent).toContain('Continue as test user');
  });

  it('hides the test-user button when dev login is disabled', async () => {
    const { el } = await render({ passkeysConfigured: true, devLoginEnabled: false, signUp: 'closed' });

    expect(el.querySelector('.dev-button')).toBeNull();
    expect(el.querySelector('.passkey-button')).not.toBeNull();
  });

  it('signs in with a passkey and goes to the home page', async () => {
    const { el, auth, navigate, settle } = await render(both);

    el.querySelector<HTMLButtonElement>('.passkey-button')!.click();
    await settle();

    expect(auth.signInWithPasskey).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('shows a message when the passkey prompt is cancelled', async () => {
    const { el, auth, navigate, settle } = await render(both);
    auth.signInWithPasskey.mockRejectedValue(new DOMException('cancelled', 'NotAllowedError'));

    el.querySelector<HTMLButtonElement>('.passkey-button')!.click();
    await settle();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('cancelled or timed out');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('creates an account with a name and a passkey', async () => {
    const { el, auth, navigate, settle } = await render(both);

    [...el.querySelectorAll<HTMLButtonElement>('.link')].find((b) => b.textContent?.includes('Create'))!.click();
    await settle();
    const input = el.querySelector<HTMLInputElement>('#name')!;
    input.value = '  Robin ';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await settle();

    expect(auth.signUpWithPasskey).toHaveBeenCalledWith('Robin');
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('asks for a name before creating an account', async () => {
    const { el, auth, settle } = await render(both);

    [...el.querySelectorAll<HTMLButtonElement>('.link')].find((b) => b.textContent?.includes('Create'))!.click();
    await settle();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await settle();

    expect(auth.signUpWithPasskey).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Enter your name');
  });

  it('asks for the invite code when the server needs one', async () => {
    const { el, auth, settle } = await render({ ...both, signUp: 'invite' });
    const type = (selector: string, text: string) => {
      const input = el.querySelector<HTMLInputElement>(selector)!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
    };
    const submit = async () => {
      el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      await settle();
    };

    [...el.querySelectorAll<HTMLButtonElement>('.link')].find((b) => b.textContent?.includes('Create'))!.click();
    await settle();
    type('#name', 'Robin');
    await submit();
    expect(auth.signUpWithPasskey).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('invite code');

    type('#invite', ' the-code ');
    await submit();
    expect(auth.signUpWithPasskey).toHaveBeenCalledWith('Robin', 'the-code');
  });

  it('offers no new account when signing up is closed', async () => {
    const { el } = await render({ ...both, signUp: 'closed' });

    expect(el.querySelector('.passkey-button')).not.toBeNull();
    expect(el.textContent).not.toContain('Create an account');
  });

  it('says so when the browser has no passkey support', async () => {
    const { el } = await render(both, false);

    expect(el.querySelector('.passkey-button')).toBeNull();
    expect(el.textContent).toContain("doesn't support passkeys");
  });

  it('signs in as the test user and goes to the home page', async () => {
    const { el, auth, navigate, settle } = await render(both);

    el.querySelector<HTMLButtonElement>('.dev-button')!.click();
    await settle();

    expect(auth.loginAsTestUser).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/');
  });
});
