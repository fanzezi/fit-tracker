import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Pages behind this guard need a signed-in user; others are sent to /login. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (!auth.isLoggedIn()) {
    return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  // First sign-in: the welcome setup comes first (it's all optional, and can be skipped).
  if (auth.user()?.setupDone === false) {
    return inject(Router).createUrlTree(['/welcome'], { queryParams: { returnUrl: state.url } });
  }
  return true;
};

/** The welcome setup: only for a signed-in user who hasn't finished or skipped it. */
export const setupGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (!auth.isLoggedIn()) return inject(Router).createUrlTree(['/login']);
  return auth.user()?.setupDone === false ? true : inject(Router).createUrlTree(['/']);
};

/** The login page itself: skip it when already signed in. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? inject(Router).createUrlTree(['/']) : true;
};
