import { IconName } from '../shared/icon';
import { distanceIn, distanceUnit, weightIn, weightUnit } from '../shared/units';
/** Shapes and per-type rules for routines. Mirrors backend/internal/api/workouts.go and backend/internal/fit/validate.go. */

export type RoutineType = 'Gym' | 'Yoga' | 'Running' | 'Other';

export type TargetField = 'sets' | 'reps' | 'weightKg' | 'durationMinutes' | 'distanceKm';

export type Target = Partial<Record<TargetField, number | null>>;

export interface RoutineSummary {
  id: string;
  name: string;
  type: RoutineType;
  itemCount: number;
  updatedAt: string;
}

export interface RoutineItem {
  id: string;
  name: string;
  target: Target;
}

export interface RoutineDetail {
  id: string;
  name: string;
  type: RoutineType;
  notes: string | null;
  items: RoutineItem[];
  createdAt: string;
  updatedAt: string;
}

export interface SaveRoutineRequest {
  name: string;
  type: RoutineType;
  notes: string | null;
  items: { name: string; target: Target }[];
}

export interface FieldInfo {
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const TARGET_FIELDS: Record<TargetField, FieldInfo> = {
  sets: { label: 'Sets', unit: '', min: 1, max: 50, step: 1 },
  reps: { label: 'Reps', unit: '', min: 1, max: 500, step: 1 },
  weightKg: { label: 'Weight', unit: 'kg', min: 0, max: 1000, step: 0.5 },
  durationMinutes: { label: 'Duration', unit: 'min', min: 0.1, max: 1440, step: 0.5 },
  distanceKm: { label: 'Distance', unit: 'km', min: 0.01, max: 1000, step: 0.1 },
};

/** A field as a form shows it: weight and distance in the person's own units. */
export function fieldInfo(field: TargetField): FieldInfo {
  const info = TARGET_FIELDS[field];
  if (field === 'weightKg') return { ...info, unit: weightUnit(), max: Math.round(weightIn(info.max)) };
  if (field === 'distanceKm') return { ...info, unit: distanceUnit(), max: Math.round(distanceIn(info.max)) };
  return info;
}

export interface RoutineTypeInfo {
  value: RoutineType;
  label: string;
  icon: IconName;
  /** Target fields shown for this type, in display order. */
  fields: TargetField[];
  /** Fields that must be filled for every exercise. */
  required: TargetField[];
  /** At least one of these must be filled (running: distance or duration). */
  oneOf?: TargetField[];
  /** When this field is filled, `required` no longer applies (gym: a timed cardio exercise). */
  requiredUnless?: TargetField;
  exercisePlaceholder: string;
}

export const ROUTINE_TYPES: Record<RoutineType, RoutineTypeInfo> = {
  Gym: {
    value: 'Gym',
    label: 'Gym',
    icon: 'dumbbell',
    fields: ['sets', 'reps', 'weightKg', 'durationMinutes'],
    required: ['sets', 'reps'],
    requiredUnless: 'durationMinutes',
    exercisePlaceholder: 'e.g. Bench press',
  },
  Yoga: {
    value: 'Yoga',
    label: 'Yoga',
    icon: 'yoga',
    fields: ['durationMinutes'],
    required: ['durationMinutes'],
    exercisePlaceholder: 'e.g. Downward dog',
  },
  Running: {
    value: 'Running',
    label: 'Running',
    icon: 'run',
    fields: ['distanceKm', 'durationMinutes'],
    required: [],
    oneOf: ['distanceKm', 'durationMinutes'],
    exercisePlaceholder: 'e.g. Easy run',
  },
  Other: {
    value: 'Other',
    label: 'Other',
    icon: 'sparkle',
    fields: ['sets', 'reps', 'weightKg', 'durationMinutes', 'distanceKm'],
    required: [],
    exercisePlaceholder: 'e.g. Stretching',
  },
};

export const ROUTINE_TYPE_LIST = Object.values(ROUTINE_TYPES);
