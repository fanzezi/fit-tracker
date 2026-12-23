import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { authGuard, guestGuard, setupGuard } from './auth.guard';

describe('auth guards', () => {
  const loggedIn = signal(false);
  const user = signal<{ setupDone?: boolean } | null>({ setupDone: true });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { isLoggedIn: loggedIn, user } }],
    });
  });

  const run = (guard: typeof authGuard, url = '/') =>
    TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );

  it('sends signed-out users to /login with a return url', () => {
    loggedIn.set(false);
    const result = run(authGuard, '/routines');
    expect(result).toBeInstanceOf(UrlTree);
    expect((result as UrlTree).toString()).toBe('/login?returnUrl=%2Froutines');
  });

  it('lets signed-in users through', () => {
    loggedIn.set(true);
    expect(run(authGuard)).toBe(true);
  });

  it('skips the login page for signed-in users', () => {
    loggedIn.set(true);
    expect((run(guestGuard) as UrlTree).toString()).toBe('/');
  });

  it('sends a first sign-in to the welcome setup, then back where it was going', () => {
    loggedIn.set(true);
    user.set({ setupDone: false });
    expect((run(authGuard, '/goals') as UrlTree).toString()).toBe('/welcome?returnUrl=%2Fgoals');
    expect(run(setupGuard)).toBe(true);

    user.set({ setupDone: true });
    expect(run(authGuard, '/goals')).toBe(true);
    expect((run(setupGuard) as UrlTree).toString()).toBe('/'); // done: no second time
  });
});
