import { formatMinutes } from '../shared/format';
import { formatWeight } from '../shared/units';
import { NewRecord } from '../records/record.models';
import { RoutineType, Target } from '../routines/routine.models';

/** Mirrors backend/internal/api/workouts.go and backend/internal/fit/workouts.go */

export interface WorkoutSummary {
  id: string;
  date: string;
  name: string;
  type: RoutineType;
  routineId: string | null;
  exerciseCount: number;
  volumeKg: number;
  distanceKm: number;
  durationMinutes: number;
}

export interface WorkoutItem {
  id: string;
  name: string;
  /** What was actually done (same fields as a routine target). */
  actual: Target;
  /** Set by set, when it was logged like that; `actual` is then a summary. */
  sets: SetLog[];
}

export interface WorkoutDetail {
  id: string;
  date: string;
  name: string;
  type: RoutineType;
  routineId: string | null;
  notes: string | null;
  items: WorkoutItem[];
  createdAt: string;
  updatedAt: string;
  /** The program day this workout completes, if any. */
  programDayId: string | null;
  /** Logged in focus mode: edited there, not in the form. */
  perSet: boolean;
  inProgress: boolean;
  /** Personal records this workout set. */
  records: NewRecord[];
}

export interface SaveWorkoutRequest {
  date: string;
  routineId: string | null;
  name: string;
  type: RoutineType;
  notes: string | null;
  /** `sets` when they differed; `actual` then only has the time and distance. */
  items: { name: string; actual: Target; sets?: SetLog[] }[];
  programDayId: string | null;
}

export interface ExerciseProgress {
  name: string;
  timesLogged: number;
  lastDate: string;
  lastSets: number | null;
  lastReps: number | null;
  lastWeightKg: number | null;
  bestWeightKg: number | null;
  totalVolumeKg: number;
  lastDistanceKm: number | null;
  lastDurationMinutes: number | null;
}

export interface Stats {
  totalWorkouts: number;
  workoutsLast7Days: number;
  workoutsThisMonth: number;
  /** Days since Monday with at least one workout (0–7). */
  activeDaysThisWeek: number;
  totalSets: number;
  totalReps: number;
  totalVolumeKg: number;
  totalDistanceKm: number;
  totalDurationMinutes: number;
  lastWorkout: { id: string; date: string; name: string; type: RoutineType } | null;
  byType: { type: RoutineType; count: number }[];
  weekly: { weekStart: string; count: number }[];
  exercises: ExerciseProgress[];
}

/**
 * Fixed colour per workout type: slots 1–4 of the validated categorical palette, in order,
 * each with a light and a dark step (see styles.scss).
 * A type keeps its colour everywhere. Always shown next to the type's icon or name,
 * never as the only cue.
 */
export const TYPE_COLORS: Record<RoutineType, string> = {
  Gym: 'var(--chart-1)', // slot 1 blue
  Yoga: 'var(--chart-2)', // slot 2 orange
  Running: 'var(--chart-3)', // slot 3 aqua
  Other: 'var(--chart-4)', // slot 4 yellow
};

// ---- Focus mode (mirrors backend/internal/api/focus.go) ----

export interface SetLog {
  reps: number | null;
  weightKg: number | null;
  durationMinutes: number | null;
}

export interface SetHistory {
  date: string;
  set: SetLog;
}

export interface FocusEntry {
  id: string;
  name: string;
  plan: Target;
  dropset: boolean;
  supersetGroup: number | null;
  sets: SetLog[];
  last: SetHistory | null;
  best: SetHistory | null;
}

export interface FocusWorkout {
  id: string;
  name: string;
  date: string;
  inProgress: boolean;
  currentEntry: number;
  notes: string | null;
  programDayId: string | null;
  createdAt: string;
  entries: FocusEntry[];
}

export interface OngoingWorkout {
  id: string;
  name: string;
  startedAt: string;
  exerciseCount: number;
  exercisesStarted: number;
  currentEntry: number;
}

/** "8 × 60 kg", "12 reps", "20 min". */
export function describeSet(s: SetLog): string {
  if (s.durationMinutes != null && s.reps == null) return formatMinutes(s.durationMinutes);
  const reps = s.reps ?? 0;
  return s.weightKg != null ? `${reps} × ${formatWeight(s.weightKg)}` : `${reps} reps`;
}