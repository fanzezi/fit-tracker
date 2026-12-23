import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { localDate } from '../../mood/mood.models';
import { fromFeetInches, heightError } from '../../profile/height';
import { measurementRange, measurementToApi, problemMessage } from '../../profile/measurements/measurement.models';
import { squarePhoto } from '../../profile/photo';
import { Avatar } from '../../shared/avatar';
import { DistanceUnit, WeightUnit, units, weightUnit } from '../../shared/units';

type Step = 'you' | 'units' | 'body';
const STEPS: Step[] = ['you', 'units', 'body'];

/**
 * Shown once, after the first sign-in: photo and name, units, then height, birthday and weight.
 * Every field is optional; each step can be skipped, or the whole setup. All of it can be changed
 * later on the Profile page.
 */
@Component({
  selector: 'app-welcome',
  imports: [Avatar],
  templateUrl: './welcome.html',
  styleUrl: './welcome.scss',
})
export class WelcomePage {
  /** Where the person was going before setup (from the guard). */
  readonly returnUrl = input<string>('/');

  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  protected readonly steps = STEPS;
  protected readonly step = signal<Step>('you');
  protected readonly index = computed(() => STEPS.indexOf(this.step()));
  protected readonly last = computed(() => this.index() === STEPS.length - 1);

  protected readonly busy = signal(false);
  protected readonly message = signal<string | null>(null);

  // Step 1: you
  protected readonly name = signal(this.auth.user()?.displayName ?? '');

  // Step 2: units (saved when leaving the step, so step 3 already asks in them)
  protected readonly weight = signal<WeightUnit>(this.auth.user()?.weightUnit ?? 'Kg');
  protected readonly distance = signal<DistanceUnit>(this.auth.user()?.distanceUnit ?? 'Km');

  // Step 3: body
  protected readonly imperial = computed(() => units().distance === 'Mi');
  protected readonly weightUnit = weightUnit;
  protected readonly weightRange = computed(() => measurementRange('Weight'));
  protected readonly today = localDate();
  protected readonly cm = signal<number | null>(null);
  protected readonly feet = signal<number | null>(null);
  protected readonly inches = signal<number | null>(null);
  protected readonly birthDate = signal('');
  protected readonly bodyWeight = signal<number | null>(null);

  protected read(event: Event): number | null {
    const value = (event.target as HTMLInputElement).value;
    return value === '' ? null : Number(value);
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected back(): void {
    this.message.set(null);
    this.step.set(STEPS[Math.max(0, this.index() - 1)]);
  }

  /** Saves what this step changed (nothing is required), then goes on. */
  protected async next(): Promise<void> {
    await this.run(async () => {
      await this.saveStep();
      await this.advance();
    });
  }

  /** Leaves this step's fields as they are. */
  protected async skipStep(): Promise<void> {
    await this.run(() => this.advance());
  }

  /** Everything can wait: straight to the app. */
  protected async skipAll(): Promise<void> {
    await this.run(() => this.finish());
  }

  protected async pickPhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return this.message.set('Choose a picture (JPEG, PNG, WebP…).');
    await this.run(async () => {
      let photo: Blob;
      try {
        photo = await squarePhoto(file);
      } catch {
        throw new Error("This browser can't read that picture. Try a JPEG or PNG.");
      }
      await this.auth.uploadPhoto(photo);
    });
  }

  private async saveStep(): Promise<void> {
    const user = this.auth.user();
    switch (this.step()) {
      case 'you': {
        const name = this.name().trim();
        // An empty name keeps the one from sign-up.
        if (name && name !== user?.displayName) await this.auth.updateProfile({ displayName: name });
        return;
      }
      case 'units':
        if (this.weight() !== (user?.weightUnit ?? 'Kg') || this.distance() !== (user?.distanceUnit ?? 'Km')) {
          await this.auth.updateProfile({ weightUnit: this.weight(), distanceUnit: this.distance() });
        }
        return;
      case 'body': {
        const heightCm = this.imperial() ? fromFeetInches(this.feet(), this.inches()) : this.cm();
        const error = heightError(heightCm, this.imperial());
        if (error) throw new Error(error);
        const kg = this.bodyWeight();
        const { min, max } = this.weightRange();
        if (kg !== null && !(kg >= min && kg <= max)) throw new Error(`Weight must be between ${min} and ${max} ${weightUnit()}.`);
        if (this.birthDate() && this.birthDate() > this.today) throw new Error("That birthday is in the future.");

        if (heightCm !== null || this.birthDate()) {
          await this.auth.updateProfile({
            ...(heightCm !== null ? { heightCm } : {}),
            ...(this.birthDate() ? { birthDate: this.birthDate() } : {}),
          });
        }
        if (kg !== null) {
          await firstValueFrom(
            this.http.post('/api/measurements', { date: this.today, values: { Weight: measurementToApi('Weight', kg) } }),
          );
        }
        return;
      }
    }
  }

  private async advance(): Promise<void> {
    if (this.last()) return this.finish();
    this.step.set(STEPS[this.index() + 1]);
  }

  private async finish(): Promise<void> {
    await this.auth.finishSetup();
    await this.router.navigateByUrl(this.returnUrl() || '/');
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      await action();
    } catch (err) {
      this.message.set(
        err instanceof Error && !('status' in err) ? err.message : problemMessage(err, "Couldn't save. Try again, or skip for now."),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
