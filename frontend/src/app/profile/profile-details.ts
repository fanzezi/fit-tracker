import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { AuthService, User } from '../core/auth.service';
import { localDate } from '../mood/mood.models';
import { formatNumber } from '../shared/format';
import { DistanceUnit, WeightUnit, units } from '../shared/units';
import { fromFeetInches, heightError, toFeetInches } from './height';
import { MeasurementStore, problemMessage } from './measurements/measurement.models';

/** Whole years between a yyyy-MM-dd birthday and today. */
export function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** Body mass index from kg and cm, one decimal. */
export function bmi(kg: number, cm: number): number {
  return Math.round((kg / (cm / 100) ** 2) * 10) / 10;
}

/** The usual adult ranges (WHO). */
export function bmiRange(value: number): string {
  if (value < 18.5) return 'below the 18.5–24.9 range';
  if (value < 25) return 'in the 18.5–24.9 range';
  if (value < 30) return 'in the 25–29.9 range';
  return '30 or above';
}

/** Height, birthday and units, what they give (age, BMI), and downloading your data. */
@Component({
  selector: 'app-profile-details',
  template: `
    <section class="card details-card" aria-labelledby="details-title">
      <h2 id="details-title">Details and units</h2>

      <form class="details" (submit)="$event.preventDefault(); save()">
        @if (imperial()) {
          <fieldset class="field height">
            <legend>Height</legend>
            <div class="pair">
              <label class="visually-hidden" for="height-ft">Feet</label>
              <input id="height-ft" type="number" inputmode="numeric" min="1" max="9" [value]="feet() ?? ''" (input)="feet.set(read($event))" />
              <span>ft</span>
              <label class="visually-hidden" for="height-in">Inches</label>
              <input id="height-in" type="number" inputmode="decimal" min="0" max="11.9" step="0.5" [value]="inches() ?? ''" (input)="inches.set(read($event))" />
              <span>in</span>
            </div>
          </fieldset>
        } @else {
          <div class="field height">
            <label for="height-cm">Height</label>
            <div class="pair">
              <input id="height-cm" type="number" inputmode="decimal" min="50" max="275" step="0.5" [value]="cm() ?? ''" (input)="cm.set(read($event))" />
              <span>cm</span>
            </div>
          </div>
        }
        <div class="field">
          <label for="birthday">Birthday</label>
          <input id="birthday" type="date" [max]="today" [value]="birthDate()" (change)="birthDate.set($any($event.target).value)" />
        </div>
        <div class="save">
          <button type="submit" class="btn" [disabled]="saving() || !changed()">{{ saving() ? 'Saving…' : 'Save' }}</button>
          @if (saved()) {
            <span class="muted" role="status">Saved</span>
          }
        </div>
      </form>
      @if (message(); as text) {
        <p class="alert" role="alert">{{ text }}</p>
      }

      @if (facts().length) {
        <ul class="facts">
          @for (f of facts(); track f.label) {
            <li><span class="muted">{{ f.label }}</span> <strong>{{ f.value }}</strong> <span class="muted">{{ f.note }}</span></li>
          }
        </ul>
        @if (bmiValue() !== null) {
          <p class="muted small">BMI is a rough guide from weight and height only: it can't tell muscle from fat.</p>
        }
      } @else {
        <p class="muted small">Add your height and log your weight to see your BMI.</p>
      }

      <div class="units">
        <div class="unit-row">
          <span id="weight-unit-label">Weight</span>
          <div class="unit-choice" role="group" aria-labelledby="weight-unit-label">
            @for (o of weightOptions; track o.value) {
              <button type="button" [attr.aria-pressed]="user().weightUnit === o.value || (!user().weightUnit && o.value === 'Kg')"
                      (click)="setWeightUnit(o.value)" [disabled]="saving()">{{ o.label }}</button>
            }
          </div>
        </div>
        <div class="unit-row">
          <span id="distance-unit-label">Distance and size</span>
          <div class="unit-choice" role="group" aria-labelledby="distance-unit-label">
            @for (o of distanceOptions; track o.value) {
              <button type="button" [attr.aria-pressed]="user().distanceUnit === o.value || (!user().distanceUnit && o.value === 'Km')"
                      (click)="setDistanceUnit(o.value)" [disabled]="saving()">{{ o.label }}</button>
            }
          </div>
        </div>
        <p class="muted small">Used everywhere in FitTrack. Your numbers are kept as they are and only shown differently.</p>
      </div>

      <div class="export">
        <div>
          <strong>Your data</strong>
          <p class="muted small">Every workout, routine, mood, goal and measurement as one JSON file.</p>
        </div>
        <a class="btn" href="/api/profile/export" download>Download</a>
      </div>
    </section>
  `,
  styles: `
    .details-card { display: grid; gap: 1rem; padding: 1.25rem; }
    h2 { margin: 0; font-size: 1.1rem; }
    .details { display: flex; gap: 0.75rem 1rem; align-items: flex-end; flex-wrap: wrap; }
    .details .field { margin: 0; }
    fieldset { border: 0; padding: 0; min-width: 0; }
    // Looks like the other fields' labels (global .field label).
    legend { padding: 0; margin-bottom: 0.35rem; font-size: 0.85rem; font-weight: 500; color: var(--muted); }
    .pair { display: flex; align-items: center; gap: 0.4rem;
      input { width: 5rem; padding: 0.55rem 0.7rem; }
      span { color: var(--muted); font-size: 0.875rem; } }
    input[type='date'] { padding: 0.55rem 0.7rem; }
    .save { display: flex; align-items: center; gap: 0.6rem; }
    .muted { color: var(--muted); }
    .small { font-size: 0.8rem; margin: 0; }
    .alert { margin: 0; }
    .facts { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.5rem 1.75rem;
      li { display: inline-flex; align-items: baseline; gap: 0.35rem; font-size: 0.95rem; } .muted { font-size: 0.85rem; } }
    .units { display: grid; gap: 0.6rem; padding-top: 1rem; border-top: 1px solid var(--border); }
    .unit-row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap;
      > span { font-weight: 600; font-size: 0.9rem; } }
    .unit-choice { display: inline-flex; padding: 0.2rem; border-radius: 99px; background: var(--surface-2); border: 1px solid var(--border);
      button { border: 0; background: none; color: var(--muted); font: inherit; font-size: 0.85rem; font-weight: 600;
        padding: 0.35rem 0.9rem; border-radius: 99px; cursor: pointer; }
      button[aria-pressed='true'] { background: var(--surface); color: var(--text); box-shadow: var(--shadow-small); }
      button:disabled { cursor: default; } }
    .export { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding-top: 1rem;
      border-top: 1px solid var(--border); flex-wrap: wrap;
      p { margin-top: 0.15rem; } }
  `,
})
export class ProfileDetails {
  readonly user = input.required<User>();

  private readonly auth = inject(AuthService);
  private readonly measurements = inject(MeasurementStore);

  protected readonly today = localDate();
  protected readonly weightOptions: { value: WeightUnit; label: string }[] = [
    { value: 'Kg', label: 'kg' },
    { value: 'Lb', label: 'lb' },
  ];
  protected readonly distanceOptions: { value: DistanceUnit; label: string }[] = [
    { value: 'Km', label: 'km · cm' },
    { value: 'Mi', label: 'mi · in' },
  ];

  protected readonly imperial = computed(() => units().distance === 'Mi');

  // The form, in the units shown.
  protected readonly cm = signal<number | null>(null);
  protected readonly feet = signal<number | null>(null);
  protected readonly inches = signal<number | null>(null);
  protected readonly birthDate = signal('');

  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly message = signal<string | null>(null);

  constructor() {
    // Fill the form from the saved profile (again after saving, or when the units change).
    effect(() => {
      const u = this.user();
      this.imperial();
      untracked(() => this.fill(u));
    });
  }

  /** The height in the form, in cm (null when empty). */
  private readonly heightCm = computed(() => {
    return this.imperial() ? fromFeetInches(this.feet(), this.inches()) : this.cm();
  });

  protected readonly changed = computed(() => {
    const u = this.user();
    const h = this.heightCm();
    const sameHeight = h === null ? u.heightCm == null : u.heightCm != null && Math.abs(h - u.heightCm) < 0.06;
    return !sameHeight || (this.birthDate() || null) !== (u.birthDate ?? null);
  });

  protected readonly bmiValue = computed(() => {
    const cm = this.user().heightCm;
    const kg = this.measurements.latest('Weight')?.value;
    return cm && kg ? bmi(kg, cm) : null;
  });

  protected readonly facts = computed(() => {
    const u = this.user();
    const list: { label: string; value: string; note: string }[] = [];
    if (u.birthDate) list.push({ label: 'Age', value: String(ageOn(u.birthDate, this.today)), note: '' });
    const b = this.bmiValue();
    if (b !== null) list.push({ label: 'BMI', value: formatNumber(b), note: bmiRange(b) });
    return list;
  });

  protected read(event: Event): number | null {
    const value = (event.target as HTMLInputElement).value;
    return value === '' ? null : Number(value);
  }

  protected async save(): Promise<void> {
    const h = this.heightCm();
    const error = heightError(h, this.imperial());
    if (error) return this.message.set(error);
    // Unchanged height (only shown rounded) keeps its exact stored value.
    const stored = this.user().heightCm ?? null;
    const heightCm = stored !== null && h !== null && Math.abs(h - stored) < 0.06 ? stored : h;
    await this.run(() => this.auth.updateProfile({ heightCm, birthDate: this.birthDate() || null }), true);
  }

  protected setWeightUnit(weightUnit: WeightUnit): Promise<void> {
    return this.run(() => this.auth.updateProfile({ weightUnit }), false);
  }

  protected setDistanceUnit(distanceUnit: DistanceUnit): Promise<void> {
    return this.run(() => this.auth.updateProfile({ distanceUnit }), false);
  }

  private fill(u: User): void {
    const h = u.heightCm ?? null;
    this.cm.set(h);
    if (h === null) {
      this.feet.set(null);
      this.inches.set(null);
    } else {
      const { feet, inches } = toFeetInches(h);
      this.feet.set(feet);
      this.inches.set(inches);
    }
    this.birthDate.set(u.birthDate ?? '');
  }

  private async run(action: () => Promise<unknown>, showSaved: boolean): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.saved.set(false);
    this.message.set(null);
    try {
      await action();
      this.saved.set(showSaved);
    } catch (err) {
      this.message.set(problemMessage(err, "Couldn't save. Try again."));
    } finally {
      this.saving.set(false);
    }
  }
}
