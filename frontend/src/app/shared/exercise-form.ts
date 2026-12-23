import { AbstractControl, FormControl, FormGroup, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { ROUTINE_TYPES, RoutineType, Target, TargetField, fieldInfo } from '../routines/routine.models';
import { distanceForForm, distanceFromForm, weightForForm, weightFromForm } from './units';

/**
 * One exercise row in a form: a name plus its numbers. Used for routine targets
 * (what you plan) and for logged workouts (what you actually did).
 */
export type ExerciseForm = FormGroup<{
  name: FormControl<string>;
  sets: FormControl<number | null>;
  reps: FormControl<number | null>;
  weightKg: FormControl<number | null>;
  durationMinutes: FormControl<number | null>;
  distanceKm: FormControl<number | null>;
}>;

export const NAME_MAX = 100;
export const NOTES_MAX = 2000;
export const MAX_EXERCISES = 50;

const INTEGER_FIELDS: TargetField[] = ['sets', 'reps'];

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
  const validators = [Validators.min(min), Validators.max(max)];
  if (INTEGER_FIELDS.includes(field)) validators.push(integer);
  return new FormControl<number | null>(value ?? null, validators);
}

/** The stored kg/km behind each form, so an unchanged number is saved exactly as it was. */
const stored = new WeakMap<ExerciseForm, Target>();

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
    },
    { validators: typeRules(getType) },
  );
  stored.set(form, values);
  return form;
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
