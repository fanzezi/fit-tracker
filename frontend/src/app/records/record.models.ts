import { distanceIn, distanceUnit, paceIn, weightIn, weightUnit } from '../shared/units';
import { formatMinutes, formatNumber, formatPrecise } from '../shared/format';

/** Mirrors backend/internal/fit/records.go */
export type RecordKind =
  | 'HeaviestWeight'
  | 'OneRepMax'
  | 'MostVolume'
  | 'MostReps'
  | 'LongestDistance'
  | 'FastestPace'
  | 'LongestDuration';

/** A record set in one workout, and the best it beat. */
export interface NewRecord {
  exercise: string;
  kind: RecordKind;
  value: number;
  previous: number;
}

export interface PersonalRecord {
  kind: RecordKind;
  value: number;
  date: string;
  workoutId: string;
  workoutName: string;
  previous: number | null;
}

export interface ExerciseRecords {
  exercise: string;
  latestDate: string;
  records: PersonalRecord[];
}

export const RECORD_LABELS: Record<RecordKind, string> = {
  HeaviestWeight: 'Heaviest weight',
  OneRepMax: 'Estimated 1-rep max',
  MostVolume: 'Most in one workout',
  MostReps: 'Most reps in a set',
  LongestDistance: 'Longest distance',
  FastestPace: 'Fastest pace',
  LongestDuration: 'Longest time',
};

/** What the 1-rep max means, for a tooltip or footnote. */
export const ONE_REP_MAX_HINT = 'What you could likely lift once, estimated from a set of up to 12 reps.';

/** 5.5 → "5:30" (minutes:seconds). */
export function minutesAndSeconds(minutes: number): string {
  let whole = Math.floor(minutes);
  let seconds = Math.round((minutes - whole) * 60);
  if (seconds === 60) {
    whole += 1;
    seconds = 0;
  }
  return `${whole}:${String(seconds).padStart(2, '0')}`;
}

/** A record's value (stored in kg, km, minutes per km) in the person's own units. */
export function recordValueIn(kind: RecordKind, value: number): number {
  switch (kind) {
    case 'HeaviestWeight':
    case 'OneRepMax':
    case 'MostVolume':
      return weightIn(value);
    case 'LongestDistance':
      return distanceIn(value);
    case 'FastestPace':
      return paceIn(value);
    default:
      return value;
  }
}

/** "65 kg", "20 reps", "5:30 /km", "45 min" (or lb, mi and /mi). */
export function formatRecord(kind: RecordKind, value: number): string {
  const v = recordValueIn(kind, value);
  switch (kind) {
    case 'HeaviestWeight':
    case 'OneRepMax':
    case 'MostVolume':
      return `${formatNumber(v)} ${weightUnit()}`;
    case 'MostReps':
      return `${formatNumber(v)} reps`;
    case 'LongestDistance':
      return `${formatPrecise(v)} ${distanceUnit()}`;
    case 'FastestPace':
      return `${minutesAndSeconds(v)} /${distanceUnit()}`;
    case 'LongestDuration':
      return formatMinutes(v);
  }
}

/** "Heaviest weight 65 kg (was 62.5 kg)". */
export function describeRecord(r: NewRecord): string {
  return `${RECORD_LABELS[r.kind]} ${formatRecord(r.kind, r.value)} (was ${formatRecord(r.kind, r.previous)})`;
}
