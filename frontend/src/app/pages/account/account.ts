import { ConfirmService } from '../../shared/confirm/confirm.service';
import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService, Passkey } from '../../core/auth.service';
import { passkeyErrorMessage } from '../../core/webauthn';
import { AchievementsPreview } from '../../achievements/achievements-preview';
import { AppearanceCard } from '../../profile/appearance-card';
import { LifetimeStatsCard } from '../../profile/lifetime-stats';
import { MeasurementStore } from '../../profile/measurements/measurement.models';
import { MeasurementsCard } from '../../profile/measurements/measurements';
import { ProfileCard } from '../../profile/profile-card';
import { ProfileDetails } from '../../profile/profile-details';
import { Icon } from '../../shared/icon';

/** The signed-in person's profile: photo and name, all-time stats, body measurements, details and units, look, passkeys. */
@Component({
  selector: 'app-account',
  imports: [DatePipe, Icon, ProfileCard, LifetimeStatsCard, AchievementsPreview, MeasurementsCard, ProfileDetails, AppearanceCard],
  providers: [MeasurementStore],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class AccountPage {
  private readonly confirm = inject(ConfirmService);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly passkeys = httpResource<Passkey[]>(() => '/api/account/passkeys');
  protected readonly supported = this.auth.passkeysSupported();
  protected readonly busy = signal(false);
  protected readonly message = signal<string | null>(null);

  protected async add(): Promise<void> {
    await this.run(() => this.auth.addPasskey());
  }

  protected async remove(passkey: Passkey): Promise<void> {
    const yes = await this.confirm.ask({
      icon: 'key',
      title: `Remove "${passkey.name}"?`,
      message: "You won't be able to sign in with this passkey any more.",
      confirmLabel: 'Remove passkey',
      tone: 'danger',
    });
    if (!yes) return;
    await this.run(() => this.auth.removePasskey(passkey.id));
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      await action();
      this.passkeys.reload();
    } catch (err) {
      this.message.set(passkeyErrorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
