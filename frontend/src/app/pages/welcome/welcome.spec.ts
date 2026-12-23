import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService, User } from '../../core/auth.service';
import { DistanceUnit, WeightUnit, units } from '../../shared/units';
import { WelcomePage } from './welcome';

const tick = () => new Promise((r) => setTimeout(r));

describe('WelcomePage', () => {
  afterEach(() => units.set({ weight: 'Kg', distance: 'Km' }));

  function render() {
    const user = signal<User>({ id: 'u1', displayName: 'Sam', setupDone: false, weightUnit: 'Kg', distanceUnit: 'Km' });
    const auth = {
      user,
      updateProfile: vi.fn(async (changes: Partial<User>) => {
        user.update((u) => ({ ...u, ...changes }));
        // Like the real service: the units apply at once.
        units.set({ weight: user().weightUnit as WeightUnit, distance: user().distanceUnit as DistanceUnit });
      }),
      uploadPhoto: vi.fn().mockResolvedValue(undefined),
      finishSetup: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      imports: [WelcomePage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: auth }],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(WelcomePage);
    fixture.componentRef.setInput('returnUrl', '/goals');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await tick();
      fixture.detectChanges();
    };
    const click = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const type = (selector: string, value: string, event = 'input') => {
      const input = el.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event(event));
    };
    return { el, auth, http, navigate, settle, click, type };
  }

  it('saves only what was filled in, step by step, then goes where you were going', async () => {
    const { el, auth, http, navigate, click, type } = await render();
    expect(el.querySelector('h1')?.textContent).toContain('Welcome');
    expect(el.querySelector<HTMLInputElement>('#welcome-name')!.value).toBe('Sam');

    // 1. Name unchanged: nothing saved.
    await click('button[type=submit]');
    expect(auth.updateProfile).not.toHaveBeenCalled();
    expect(el.querySelector('h1')?.textContent).toContain('Your units');

    // 2. Pounds and miles.
    el.querySelectorAll<HTMLInputElement>('input[name=weight]')[1].click();
    el.querySelectorAll<HTMLInputElement>('input[name=distance]')[1].click();
    await click('button[type=submit]');
    expect(auth.updateProfile).toHaveBeenCalledWith({ weightUnit: 'Lb', distanceUnit: 'Mi' });

    // 3. Asked in feet, inches and lb now; birthday left empty.
    expect(el.querySelector('#welcome-ft')).not.toBeNull();
    expect(el.textContent).toContain('lb');
    type('#welcome-ft', '5');
    type('#welcome-in', '11');
    type('#welcome-weight', '160');
    expect(el.querySelector('button[type=submit]')?.textContent).toContain('Finish');
    el.querySelector<HTMLElement>('button[type=submit]')!.click();
    await tick();

    expect(auth.updateProfile).toHaveBeenLastCalledWith({ heightCm: 180.3 });
    const post = http.expectOne({ method: 'POST', url: '/api/measurements' });
    expect(post.request.body.values).toEqual({ Weight: 72.57 });
    post.flush([]);
    await tick();
    await tick();

    expect(auth.finishSetup).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/goals');
  });

  it('can skip a step, or the whole setup', async () => {
    const { el, auth, navigate, click, type } = await render();
    type('#welcome-name', 'Someone else');
    await click('.actions .link'); // Skip: the new name is not saved
    expect(auth.updateProfile).not.toHaveBeenCalled();
    expect(el.querySelector('h1')?.textContent).toContain('Your units');

    await click('.skip-all');
    expect(auth.finishSetup).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/goals');
  });

  it('checks the numbers before saving', async () => {
    const { el, auth, click, type, settle } = await render();
    await click('.actions .link');
    await click('.actions .link');
    type('#welcome-cm', '20');
    await click('button[type=submit]');
    await settle();

    expect(el.querySelector('.alert')?.textContent).toContain('between 50 and 275 cm');
    expect(auth.finishSetup).not.toHaveBeenCalled();
  });
});
