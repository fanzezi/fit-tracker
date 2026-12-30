import { Component, inject, input, signal, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { AuthConfig, AuthService } from '../../core/auth.service';
import { passkeyErrorMessage } from '../../core/webauthn';
import { Icon } from '../../shared/icon';

@Component({
  selector: 'app-login',
  imports: [Icon],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Query param, bound by the router (withComponentInputBinding). */
  readonly returnUrl = input<string>('/');

  /** null while loading; undefined if the API could not be reached. */
  protected readonly config = signal<AuthConfig | null | undefined>(null);
  protected readonly supported = this.auth.passkeysSupported();
  protected readonly mode = signal<'signin' | 'signup'>('signin');
  protected readonly name = signal('');
  protected readonly inviteCode = signal('');
  protected readonly busy = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly devLoginFailed = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      this.config.set(await this.auth.getConfig());
    } catch {
      this.config.set(undefined);
    }
  }

  protected switchTo(mode: 'signin' | 'signup'): void {
    this.mode.set(mode);
    this.message.set(null);
  }

  protected signIn(): Promise<void> {
    return this.run(() => this.auth.signInWithPasskey());
  }

  protected signUp(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.name().trim();
    if (!name) {
      this.message.set('Enter your name first.');
      return Promise.resolve();
    }
    if (this.config()?.signUp !== 'invite') return this.run(() => this.auth.signUpWithPasskey(name));
    const code = this.inviteCode().trim();
    if (!code) {
      this.message.set('Enter your invite code first.');
      return Promise.resolve();
    }
    return this.run(() => this.auth.signUpWithPasskey(name, code));
  }

  protected async signInAsTestUser(): Promise<void> {
    this.devLoginFailed.set(false);
    try {
      await this.auth.loginAsTestUser();
      await this.router.navigateByUrl(this.returnUrl() || '/');
    } catch {
      this.devLoginFailed.set(true);
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      await action();
      await this.router.navigateByUrl(this.returnUrl() || '/');
    } catch (err) {
      this.message.set(passkeyErrorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
