import { PersonalRecord, RecordKind } from '../records/record.models';
import { RoutineType, Target } from '../routines/routine.models';
import { describeValues } from '../shared/format';
import { SetLog, describeSet } from '../workouts/workout.models';

/** Mirrors backend/internal/fit/exercises.go */
export interface ExerciseSummary {
  name: string;
  type: RoutineType;
  timesLogged: number;
  firstDate: string;
  lastDate: string;
  /** In the latest workout with it (the heaviest set); null when that one had none. */
  lastWeightKg: number | null;
}

export interface ExercisePart {
  actual: Target;
  /** Set by set (focus mode); empty when logged as one line. */
  sets: SetLog[];
}

export interface ExerciseSession {
  workoutId: string;
  workoutName: string;
  date: string;
  type: RoutineType;
  parts: ExercisePart[];
  /** This workout's best of each kind. */
  values: Partial<Record<RecordKind, number>>;
  /** Personal records this workout set. */
  newRecords: RecordKind[];
}

export interface ExerciseHistory {
  name: string;
  records: PersonalRecord[];
  /** Newest first. */
  sessions: ExerciseSession[];
}

/** Order and wording of the chart's choices. */
export const CHART_KINDS: { kind: RecordKind; label: string }[] = [
  { kind: 'HeaviestWeight', label: 'Heaviest set' },
  { kind: 'OneRepMax', label: 'Est. 1-rep max' },
  { kind: 'MostVolume', label: 'Volume' },
  { kind: 'MostReps', label: 'Reps' },
  { kind: 'LongestDistance', label: 'Distance' },
  { kind: 'FastestPace', label: 'Pace' },
  { kind: 'LongestDuration', label: 'Time' },
];

/** "4 × 8 · 60 kg", or set by set: "10 × 60 kg, 8 × 62.5 kg". */
export function describePart(part: ExercisePart): string {
  return part.sets.length > 0 ? part.sets.map(describeSet).join(', ') : describeValues(part.actual) || '—';
}

/** Link to an exercise's history (its name is the address, encoded by the router). */
export function historyLink(name: string): string[] {
  return ['/exercises', name.trim()];
}
