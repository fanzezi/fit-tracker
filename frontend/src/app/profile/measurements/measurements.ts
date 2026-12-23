import { ConfirmService } from '../../shared/confirm/confirm.service';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ChartPoint, ProgressChart } from '../../exercises/progress-chart/progress-chart';
import { localDate } from '../../mood/mood.models';
import { formatNumber, formatShortDate } from '../../shared/format';
import {
  MEASUREMENT_KINDS,
  Measurement,
  MeasurementKind,
  MeasurementStore,
  formatMeasurement,
  kindInfo,
  measurementIn,
  measurementRange,
  measurementToApi,
  measurementUnit,
  problemMessage,
} from './measurement.models';

/** How far back "change" looks. */
const CHANGE_DAYS = 30;

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** Body measurements: latest of each with its change, a chart per kind, logging and the full list. */
@Component({
  selector: 'app-measurements',
  imports: [ProgressChart],
  templateUrl: './measurements.html',
  styleUrl: './measurements.scss',
})
export class MeasurementsCard {
  private readonly confirm = inject(ConfirmService);
  protected readonly store = inject(MeasurementStore);
  private readonly http = inject(HttpClient);

  protected readonly kinds = MEASUREMENT_KINDS;
  protected readonly unit = measurementUnit;
  protected readonly range = measurementRange;
  protected readonly date = (iso: string) => formatShortDate(iso);
  protected readonly today = localDate();

  /** One tile per kind you've logged, in the fixed order. */
  protected readonly tiles = computed(() =>
    MEASUREMENT_KINDS.map((k) => this.tile(k.kind)).filter((t) => t !== null),
  );

  protected readonly selected = linkedSignal<MeasurementKind | null>(() => this.tiles()[0]?.kind ?? null);
  protected readonly showList = signal(false);

  /** Oldest first, in the person's units. */
  protected readonly points = computed<ChartPoint[]>(() => {
    const kind = this.selected();
    if (!kind) return [];
    return this.store
      .of(kind)
      .map((m) => ({ date: m.date, value: measurementIn(kind, m.value), workoutName: '', record: false }))
      .reverse();
  });
  protected readonly formatter = computed(() => {
    const kind = this.selected();
    return (v: number) => (kind ? formatMeasurement(kind, v) : formatNumber(v));
  });
  protected readonly entries = computed(() => {
    const kind = this.selected();
    return kind ? this.store.of(kind) : [];
  });

  // ---- Logging ----

  protected readonly logging = signal(false);
  protected readonly saving = signal(false);
  protected readonly logDate = signal(localDate());
  protected readonly drafts = signal<Partial<Record<MeasurementKind, number | null>>>({});
  protected readonly errors = signal<Record<string, string>>({});

  protected openLog(): void {
    this.logDate.set(localDate());
    this.drafts.set({});
    this.errors.set({});
    this.logging.set(true);
  }

  protected setDraft(kind: MeasurementKind, event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    this.drafts.update((d) => ({ ...d, [kind]: raw === '' ? null : Number(raw) }));
  }

  protected async save(): Promise<void> {
    if (this.saving()) return;
    const errors: Record<string, string> = {};
    const values: Partial<Record<MeasurementKind, number>> = {};
    for (const [kind, typed] of Object.entries(this.drafts()) as [MeasurementKind, number | null][]) {
      if (typed == null) continue;
      const { min, max } = measurementRange(kind);
      if (!(typed >= min && typed <= max)) errors[kind] = `${min}–${max} ${measurementUnit(kind)}`;
      else values[kind] = measurementToApi(kind, typed);
    }
    if (!this.logDate()) errors['date'] = 'Pick a day.';
    else if (this.logDate() > localDate()) errors['date'] = "That's in the future.";
    if (Object.keys(values).length === 0 && Object.keys(errors).length === 0) errors['form'] = 'Fill in at least one.';
    this.errors.set(errors);
    if (Object.keys(errors).length) return;

    this.saving.set(true);
    try {
      await firstValueFrom(this.http.post('/api/measurements', { date: this.logDate(), values }));
      this.logging.set(false);
      // Show the chart of what was just logged (weight first if several).
      this.selected.set(MEASUREMENT_KINDS.find((k) => values[k.kind] !== undefined)!.kind);
      this.store.all.reload();
    } catch (err) {
      this.errors.set({ form: problemMessage(err, "Couldn't save. Try again.") });
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(m: Measurement): Promise<void> {
    const text = `${kindInfo(m.kind).label} ${formatMeasurement(m.kind, measurementIn(m.kind, m.value))} on ${this.date(m.date)}`;
    const yes = await this.confirm.ask({
      icon: 'ruler',
      title: 'Delete this measurement?',
      message: text,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!yes) return;
    try {
      await firstValueFrom(this.http.delete(`/api/measurements/${m.id}`));
      this.store.all.reload();
    } catch {
      this.errors.set({ list: "Couldn't delete it. Try again." });
    }
  }

  protected show(m: Measurement): string {
    return formatMeasurement(m.kind, measurementIn(m.kind, m.value));
  }

  private tile(kind: MeasurementKind) {
    const list = this.store.of(kind); // newest first
    const latest = list[0];
    if (!latest) return null;
    const value = measurementIn(kind, latest.value);

    // Against the newest value at least CHANGE_DAYS older; failing that, the oldest one.
    const cutoff = dayNumber(latest.date) - CHANGE_DAYS;
    const before = list.find((m) => dayNumber(m.date) <= cutoff) ?? (list.length > 1 ? list.at(-1)! : null);
    let change: { text: string; direction: 'up' | 'down' | 'same' } | null = null;
    if (before) {
      const diff = Math.round((value - measurementIn(kind, before.value)) * 10) / 10;
      const sign = diff > 0 ? '+' : diff < 0 ? '−' : '±';
      change = {
        text: `${sign}${formatNumber(Math.abs(diff))} ${measurementUnit(kind)} since ${this.date(before.date)}`,
        direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'same',
      };
    }
    return { kind, label: kindInfo(kind).label, value: formatMeasurement(kind, value), date: latest.date, change };
  }
}
