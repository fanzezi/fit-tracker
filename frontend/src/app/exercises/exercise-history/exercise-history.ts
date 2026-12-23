import { Icon } from '../../shared/icon';
import { httpResource } from '@angular/common/http';
import { Component, computed, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { daysAgo } from '../../dashboard/calendar';
import { localDate } from '../../mood/mood.models';
import { ONE_REP_MAX_HINT, RECORD_LABELS, RecordKind, formatRecord } from '../../records/record.models';
import { ROUTINE_TYPES } from '../../routines/routine.models';
import { formatShortDate } from '../../shared/format';
import { distanceUnit, weightUnit } from '../../shared/units';
import { CHART_KINDS, ExerciseHistory, describePart } from '../exercise.models';
import { ChartPoint, ProgressChart } from '../progress-chart/progress-chart';

/** What the chart's numbers are in, shown above it. */
function unitText(kind: RecordKind): string {
  const kg = weightUnit();
  const km = distanceUnit() === 'mi' ? 'mile' : 'km';
  return {
    HeaviestWeight: `${kg}, heaviest set of each workout`,
    OneRepMax: `${kg}, estimated from your sets of up to 12 reps`,
    MostVolume: `${kg}, reps × weight over all sets`,
    MostReps: 'reps, best set of each workout',
    LongestDistance: distanceUnit() === 'mi' ? 'miles' : 'km',
    FastestPace: `minutes per ${km}, lower is faster`,
    LongestDuration: 'minutes',
  }[kind];
}

/** One exercise: your records, a chart over time, and every workout it was in. */
@Component({
  selector: 'app-exercise-history',
  imports: [Icon, RouterLink, ProgressChart],
  templateUrl: './exercise-history.html',
  styleUrl: './exercise-history.scss',
})
export class ExerciseHistoryPage {
  /** From the address: /exercises/Bench%20press */
  readonly name = input.required<string>();

  protected readonly history = httpResource<ExerciseHistory>(
    () => `/api/exercises/history?name=${encodeURIComponent(this.name())}`,
  );

  protected readonly types = ROUTINE_TYPES;
  protected readonly labels = RECORD_LABELS;
  protected readonly oneRepMaxHint = ONE_REP_MAX_HINT;
  protected readonly format = formatRecord;
  protected readonly describe = describePart;
  protected readonly date = (iso: string) => formatShortDate(iso);
  protected readonly ago = (iso: string) => daysAgo(iso, localDate());

  protected readonly sessions = computed(() => this.history.value()?.sessions ?? []);
  protected readonly firstDate = computed(() => this.sessions().at(-1)?.date);
  protected readonly lastDate = computed(() => this.sessions()[0]?.date);

  /** Chart choices: the kinds this exercise has numbers for. */
  protected readonly kinds = computed(() =>
    CHART_KINDS.filter((k) => this.sessions().some((s) => s.values[k.kind] !== undefined)),
  );
  protected readonly kind = linkedSignal<RecordKind | null>(() => this.kinds()[0]?.kind ?? null);
  protected readonly unit = computed(() => (this.kind() ? unitText(this.kind()!) : ''));
  protected readonly showTable = signal(false);

  /** Oldest first, only workouts with a number for the chosen kind. */
  protected readonly points = computed<ChartPoint[]>(() => {
    const kind = this.kind();
    if (!kind) return [];
    return [...this.sessions()]
      .reverse()
      .filter((s) => s.values[kind] !== undefined)
      .map((s) => ({ date: s.date, value: s.values[kind]!, workoutName: s.workoutName, record: s.newRecords.includes(kind) }));
  });

  protected recordList(kinds: RecordKind[]): string {
    return kinds.map((k) => RECORD_LABELS[k]).join(', ');
  }
}
