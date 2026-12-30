import { AbstractControl, FormArray, FormControl, FormGroup, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { ROUTINE_TYPES, RoutineType, Target, TargetField, fieldInfo } from '../routines/routine.models';
import { SetLog } from '../workouts/workout.models';
import { distanceForForm, distanceFromForm, weightForForm, weightFromForm } from './units';

/** One set of a logged exercise. */
export type SetForm = FormGroup<{ reps: FormControl<number | null>; weightKg: FormControl<number | null> }>;

/**
 * One exercise in a form: a name plus its numbers. Used for routine targets (what you plan) and for logged
 * workouts (what you actually did). Logged ones have a row per set instead of sets, reps and weight.
 */
export type ExerciseForm = FormGroup<{
  name: FormControl<string>;
  sets: FormControl<number | null>;
  reps: FormControl<number | null>;
  weightKg: FormControl<number | null>;
  durationMinutes: FormControl<number | null>;
  distanceKm: FormControl<number | null>;
  rows: FormArray<SetForm>;
}>;

export const NAME_MAX = 100;
export const NOTES_MAX = 2000;
export const MAX_EXERCISES = 50;
/** Same as the API's MaxSetsPerExercise. */
export const MAX_SETS = 30;

const INTEGER_FIELDS: TargetField[] = ['sets', 'reps'];

/** Something was typed that isn't a number (see DecimalInput). */
const isNumber: ValidatorFn = (c: AbstractControl): ValidationErrors | null => (Number.isNaN(c.value) ? { number: true } : null);

const integer: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  c.value == null || Number.isInteger(c.value) ? null : { integer: true };

/**
 * Rules that depend on the workout type, which can change while editing, so it is read lazily:
 * required fields per type, and "at least one of" for running.
 */
function typeRules(getType: () => RoutineType): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const info = ROUTINE_TYPES[getType()];
    const value = group.value as Record<TargetField, number | null>;
    const errors: ValidationErrors = {};

    const exempt = info.requiredUnless != null && value[info.requiredUnless] != null;
    const missing = exempt ? [] : info.required.filter((f) => value[f] == null);
    if (missing.length) errors['missing'] = missing;

    if (info.oneOf && info.oneOf.every((f) => value[f] == null)) errors['oneOf'] = info.oneOf;

    return Object.keys(errors).length ? errors : null;
  };
}

function numberControl(field: TargetField, value: number | null | undefined): FormControl<number | null> {
  const { min, max } = fieldInfo(field);
  const validators = [isNumber, Validators.min(min), Validators.max(max)];
  if (INTEGER_FIELDS.includes(field)) validators.push(integer);
  return new FormControl<number | null>(value ?? null, validators);
}

type SetNumbers = Pick<Target, 'reps' | 'weightKg'>;

const allTheSame = (sets: SetNumbers[]): boolean =>
  sets.every((s) => s.reps === sets[0].reps && s.weightKg === sets[0].weightKg);

/**
 * The rules for sets logged one by one. Every set needs reps, except when they aren't required (a timed exercise,
 * or "Other") and the sets are all the same: those are saved as one line.
 */
function setRules(getType: () => RoutineType): ValidatorFn {
  const otherRules = typeRules(getType);
  return (group: AbstractControl): ValidationErrors | null => {
    const info = ROUTINE_TYPES[getType()];
    if (!info.fields.includes('sets')) return otherRules(group);
    const { rows, durationMinutes } = (group as ExerciseForm).getRawValue();
    const required = info.required.includes('sets') && durationMinutes == null;
    if (required && rows.length === 0) return { noSets: true };
    if (!required && allTheSame(rows)) return null;
    const missingReps = rows.flatMap((r, i) => (r.reps == null ? [i] : []));
    return missingReps.length ? { missingReps } : null;
  };
}

/** The stored kg/km behind each form, so an unchanged number is saved exactly as it was. */
const stored = new WeakMap<ExerciseForm | SetForm, Target>();

function createSetForm(set: SetNumbers = {}): SetForm {
  const form: SetForm = new FormGroup({
    reps: numberControl('reps', set.reps),
    weightKg: numberControl('weightKg', weightForForm(set.weightKg)),
  });
  stored.set(form, set);
  return form;
}

/** Weight and distance are shown (and typed) in the person's units; see exerciseValue for the way back. */
export function createExerciseForm(getType: () => RoutineType, name = '', values: Target = {}): ExerciseForm {
  const form: ExerciseForm = new FormGroup(
    {
      name: new FormControl(name, {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(NAME_MAX)],
      }),
      sets: numberControl('sets', values.sets),
      reps: numberControl('reps', values.reps),
      weightKg: numberControl('weightKg', weightForForm(values.weightKg)),
      durationMinutes: numberControl('durationMinutes', values.durationMinutes),
      distanceKm: numberControl('distanceKm', distanceForForm(values.distanceKm)),
      rows: new FormArray<SetForm>([]),
    },
    { validators: typeRules(getType) },
  );
  stored.set(form, values);
  return form;
}

/**
 * An exercise you did, with a row per set: the logged `sets`, or as many equal ones as `values` says.
 * A timed exercise (cardio) starts without rows.
 */
export function createLoggedExerciseForm(
  getType: () => RoutineType,
  name = '',
  values: Target = {},
  sets: SetLog[] = [],
): ExerciseForm {
  const { durationMinutes, distanceKm, reps, weightKg } = values;
  const form = createExerciseForm(getType, name, { durationMinutes, distanceKm });
  let rows: SetNumbers[] = sets.filter((s) => s.reps != null);
  if (rows.length === 0) {
    const timed = durationMinutes != null || distanceKm != null;
    const count = values.sets ?? (timed && reps == null && weightKg == null ? 0 : 1);
    rows = Array.from({ length: count }, () => ({ reps, weightKg }));
  }
  rows.forEach((r) => form.controls.rows.push(createSetForm(r)));
  form.setValidators(setRules(getType));
  form.updateValueAndValidity();
  return form;
}

/** One more set, filled in like the last one: usually only the reps differ. */
export function addSet(form: ExerciseForm): void {
  const rows = form.controls.rows;
  const last = rows.controls.at(-1);
  const next = createSetForm(last ? stored.get(last) : {});
  if (last) next.setValue(last.getRawValue());
  rows.push(next);
}

/** The exercise as sent to the API: trimmed name, and only the fields that belong to the type. */
export function exerciseValue(form: ExerciseForm, type: RoutineType): { name: string; values: Target } {
  const raw = form.getRawValue();
  const fields = ROUTINE_TYPES[type].fields;
  const before = stored.get(form) ?? {};
  const toApi = (f: TargetField, v: number): number =>
    f === 'weightKg' ? weightFromForm(v, before.weightKg) : f === 'distanceKm' ? distanceFromForm(v, before.distanceKm) : v;
  return {
    name: raw.name.trim(),
    values: Object.fromEntries(fields.filter((f) => raw[f] != null).map((f) => [f, toApi(f, raw[f]!)])),
  };
}

/** A logged exercise as sent to the API: set by set if they differed, or else as one line ("4 × 8 × 60 kg"). */
export function loggedExerciseValue(form: ExerciseForm, type: RoutineType): { name: string; actual: Target; sets?: SetLog[] } {
  const { name, values: actual } = exerciseValue(form, type);
  if (!ROUTINE_TYPES[type].fields.includes('sets')) return { name, actual };
  const sets = form.controls.rows.controls.map((row) => {
    const { reps, weightKg } = row.getRawValue();
    return { reps, weightKg: weightKg == null ? null : weightFromForm(weightKg, stored.get(row)?.weightKg), durationMinutes: null };
  });
  if (!allTheSame(sets)) return { name, actual, sets };

  const [first] = sets;
  // Nothing filled in: the empty row a new exercise starts with.
  if (!first || (sets.length === 1 && first.reps == null && first.weightKg == null)) return { name, actual };
  actual.sets = sets.length;
  if (first.reps != null) actual.reps = first.reps;
  if (first.weightKg != null) actual.weightKg = first.weightKg;
  return { name, actual };
}
