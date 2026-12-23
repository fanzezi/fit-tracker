import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { formatNumber } from '../../shared/format';
import { lengthIn, lengthToCm, lengthUnit, roundTo, weightIn, weightToKg, weightUnit } from '../../shared/units';

export type MeasurementKind = 'Weight' | 'BodyFat' | 'Waist' | 'Chest' | 'Hips' | 'Arms' | 'Thighs';

/** Stored in kg (weight), % (body fat) or cm (the rest). */
export interface Measurement {
  id: string;
  date: string;
  kind: MeasurementKind;
  value: number;
}

interface KindInfo {
  kind: MeasurementKind;
  label: string;
  /** Allowed range in kg, % or cm (as the API checks it). */
  min: number;
  max: number;
  hint?: string;
}

export const MEASUREMENT_KINDS: KindInfo[] = [
  { kind: 'Weight', label: 'Weight', min: 20, max: 400 },
  { kind: 'BodyFat', label: 'Body fat', min: 2, max: 75 },
  { kind: 'Waist', label: 'Waist', min: 10, max: 250, hint: 'Around the belly button' },
  { kind: 'Chest', label: 'Chest', min: 10, max: 250 },
  { kind: 'Hips', label: 'Hips', min: 10, max: 250, hint: 'Widest point' },
  { kind: 'Arms', label: 'Arm', min: 10, max: 250, hint: 'Upper arm, widest point' },
  { kind: 'Thighs', label: 'Thigh', min: 10, max: 250, hint: 'Widest point' },
];

export const kindInfo = (kind: MeasurementKind): KindInfo => MEASUREMENT_KINDS.find((k) => k.kind === kind)!;

/** "kg" / "lb", "%", "cm" / "in". */
export function measurementUnit(kind: MeasurementKind): string {
  return kind === 'Weight' ? weightUnit() : kind === 'BodyFat' ? '%' : lengthUnit();
}

/** A stored value in the person's units, rounded to one decimal. */
export function measurementIn(kind: MeasurementKind, stored: number): number {
  return roundTo(kind === 'Weight' ? weightIn(stored) : kind === 'BodyFat' ? stored : lengthIn(stored), 1);
}

/** A typed value (in the person's units) back to kg, % or cm. */
export function measurementToApi(kind: MeasurementKind, typed: number): number {
  return roundTo(kind === 'Weight' ? weightToKg(typed) : kind === 'BodyFat' ? typed : lengthToCm(typed), 2);
}

/** The allowed range, in the person's units. */
export function measurementRange(kind: MeasurementKind): { min: number; max: number } {
  const { min, max } = kindInfo(kind);
  return { min: Math.ceil(measurementIn(kind, min)), max: Math.floor(measurementIn(kind, max)) };
}

/** "72.4 kg", "18 %". */
export function formatMeasurement(kind: MeasurementKind, displayValue: number): string {
  return `${formatNumber(displayValue)} ${measurementUnit(kind)}`;
}

/**
 * The measurements of the profile page, shared by the body card (list, chart, logging)
 * and the details card (BMI from the latest weight). Provided by the page, so it loads once per visit.
 */
@Injectable()
export class MeasurementStore {
  readonly all = httpResource<Measurement[]>(() => '/api/measurements', { defaultValue: [] });

  /** Newest first, as the API sends them. */
  of(kind: MeasurementKind): Measurement[] {
    return (this.all.value() ?? []).filter((m) => m.kind === kind);
  }

  latest(kind: MeasurementKind): Measurement | undefined {
    return this.of(kind)[0];
  }
}

/** The first message of a validation problem, or a fallback. */
export function problemMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse && err.status === 400) {
    const errors = (err.error?.errors ?? {}) as Record<string, string[]>;
    const first = Object.values(errors)[0]?.[0];
    if (first) return first;
  }
  return fallback;
}
