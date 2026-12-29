import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DistanceUnit, WeightUnit, units } from '../shared/units';
import { ApiAppearance, ThemeService } from './theme.service';
import { PasskeyOptionsJson, WebAuthn, defaultPasskeyName } from './webauthn';

export interface User {
  id: string;
  displayName: string;
  /** Changes with every new photo, so the browser never shows an old one. Null: no photo. */
  photoUrl?: string | null;
  heightCm?: number | null;
  /** yyyy-MM-dd */
  birthDate?: string | null;
  weightUnit?: WeightUnit;
  distanceUnit?: DistanceUnit;
  memberSince?: string;
  /** False until the welcome setup is finished or skipped (then the app shows it after sign-in). */
  setupDone?: boolean;
  /** False until the feature tour is finished or skipped. */
  tourDone?: boolean;
  /** How the app looks; ThemeService applies it. */
  appearance?: ApiAppearance;
}

/** What the profile form saves (PUT /api/profile). */
export interface SaveProfile {
  displayName: string;
  heightCm: number | null;
  birthDate: string | null;
  weightUnit: WeightUnit;
  distanceUnit: DistanceUnit;
}

export interface AuthConfig {
  /** False when the server has no passkey settings (Authentication:Passkeys). */
  passkeysConfigured: boolean;
  /** Only true when the API runs in Development with the test-user login turned on. */
  devLoginEnabled: boolean;
  /** Whether new people can join: anyone, only with the invite code, or nobody. */
  signUp: 'open' | 'invite' | 'closed';
}

export interface Passkey {
  id: string;
  name: string;
  /** Synced across devices, for example by iCloud Keychain or Google Password Manager. */
  isBackedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly webAuthn = inject(WebAuthn);
  private readonly theme = inject(ThemeService);

  private readonly _user = signal<User | null>(null);
  readonly user = this._user.asReadonly();
  readonly isLoggedIn = computed(() => this._user() !== null);

  /** Called once at app start: asks the API who is signed in (based on the session cookie). */
  async loadCurrentUser(): Promise<void> {
    try {
      this.setUser(await firstValueFrom(this.http.get<User>('/api/auth/me')));
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.setUser(null);
        return;
      }
      throw err;
    }
  }

  getConfig(): Promise<AuthConfig> {
    return firstValueFrom(this.http.get<AuthConfig>('/api/auth/config'));
  }

  passkeysSupported(): boolean {
    return this.webAuthn.supported();
  }

  /** Asks the browser for any passkey it has for this site, then signs in with it. */
  async signInWithPasskey(): Promise<void> {
    const options = await firstValueFrom(this.http.post<PasskeyOptionsJson>('/api/auth/passkeys/login/options', {}));
    const credential = await this.webAuthn.get(options);
    this.setUser(await firstValueFrom(this.http.post<User>('/api/auth/passkeys/login', credential)));
  }

  /** Creates a new account whose only way in is a passkey made on this device. */
  async signUpWithPasskey(displayName: string, inviteCode?: string): Promise<void> {
    const options = await firstValueFrom(
      this.http.post<PasskeyOptionsJson>('/api/auth/passkeys/signup/options', { displayName, inviteCode }),
    );
    const credential = await this.webAuthn.create(options);
    this.setUser(
      await firstValueFrom(
        this.http.post<User>('/api/auth/passkeys/signup', { credential, name: defaultPasskeyName() }),
      ),
    );
  }

  /** Adds a passkey from this device to the signed-in account. */
  async addPasskey(): Promise<Passkey> {
    const options = await firstValueFrom(this.http.post<PasskeyOptionsJson>('/api/account/passkeys/options', {}));
    const credential = await this.webAuthn.create(options);
    return firstValueFrom(this.http.post<Passkey>('/api/account/passkeys', { credential, name: defaultPasskeyName() }));
  }

  removePasskey(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/account/passkeys/${id}`));
  }

  /** Development only: sign in as the shared test user. */
  async loginAsTestUser(): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/dev-login', null));
    await this.loadCurrentUser();
  }

  /** Saves some profile fields; the others keep their current values. */
  async updateProfile(changes: Partial<SaveProfile>): Promise<void> {
    const user = this._user();
    if (!user) return;
    const profile: SaveProfile = {
      displayName: user.displayName,
      heightCm: user.heightCm ?? null,
      birthDate: user.birthDate ?? null,
      weightUnit: user.weightUnit ?? 'Kg',
      distanceUnit: user.distanceUnit ?? 'Km',
      ...changes,
    };
    this.setUser(await firstValueFrom(this.http.put<User>('/api/profile', profile)));
  }

  /** The picture as the browser prepared it (square, small). */
  async uploadPhoto(photo: Blob): Promise<void> {
    this.setUser(
      await firstValueFrom(this.http.put<User>('/api/profile/photo', photo, { headers: { 'Content-Type': photo.type } })),
    );
  }

  async removePhoto(): Promise<void> {
    this.setUser(await firstValueFrom(this.http.delete<User>('/api/profile/photo')));
  }

  /** The welcome setup is finished or skipped: don't show it again. */
  async finishSetup(): Promise<void> {
    this.setUser(await firstValueFrom(this.http.post<User>('/api/profile/setup-done', null)));
  }

  /** The feature tour is finished or skipped: don't show it again. */
  async finishTour(): Promise<void> {
    this.setUser(await firstValueFrom(this.http.post<User>('/api/profile/tour-done', null)));
  }

  /** Also applies the person's units to every number the app shows, and their look. */
  private setUser(user: User | null): void {
    this._user.set(user);
    units.set({ weight: user?.weightUnit ?? 'Kg', distance: user?.distanceUnit ?? 'Km' });
    if (user) {
      this.theme.adopt(user.appearance, (appearance) => firstValueFrom(this.http.put('/api/profile/appearance', appearance)));
    } else {
      this.theme.release();
    }
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/logout', null));
    this.setUser(null);
  }
}
