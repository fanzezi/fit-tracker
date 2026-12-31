import { signal } from '@angular/core';
import { formatNumber, formatPrecise } from './format';

export type WeightUnit = 'Kg' | 'Lb';
/** Km also means body measurements in cm; Mi means inches. */
export type DistanceUnit = 'Km' | 'Mi';

export interface UnitPrefs {
  weight: WeightUnit;
  distance: DistanceUnit;
}

const LB_PER_KG = 2.20462262;
const KM_PER_MI = 1.609344;
const CM_PER_IN = 2.54;

/**
 * How the signed-in person wants numbers shown. Everything is stored (and sent to the API) in
 * kg, km and cm; these helpers convert only for showing and for what is typed into forms.
 * A signal, so templates and computed values that format numbers update when it changes.
 */
export const units = signal<UnitPrefs>({ weight: 'Kg', distance: 'Km' });

export const weightUnit = (): string => (units().weight === 'Lb' ? 'lb' : 'kg');
export const distanceUnit = (): string => (units().distance === 'Mi' ? 'mi' : 'km');
export const lengthUnit = (): string => (units().distance === 'Mi' ? 'in' : 'cm');

/** kg → the chosen unit. */
export const weightIn = (kg: number): number => (units().weight === 'Lb' ? kg * LB_PER_KG : kg);
/** The chosen unit → kg. */
export const weightToKg = (v: number): number => (units().weight === 'Lb' ? v / LB_PER_KG : v);

export const distanceIn = (km: number): number => (units().distance === 'Mi' ? km / KM_PER_MI : km);
export const distanceToKm = (v: number): number => (units().distance === 'Mi' ? v * KM_PER_MI : v);

export const lengthIn = (cm: number): number => (units().distance === 'Mi' ? cm / CM_PER_IN : cm);
export const lengthToCm = (v: number): number => (units().distance === 'Mi' ? v * CM_PER_IN : v);

/** Minutes per km → minutes per km or per mile. */
export const paceIn = (minPerKm: number): number => (units().distance === 'Mi' ? minPerKm * KM_PER_MI : minPerKm);

/** "62.5 kg" / "137.8 lb". */
export const formatWeight = (kg: number): string => `${formatNumber(weightIn(kg))} ${weightUnit()}`;
/** "5.25 km" / "3.26 mi". */
export const formatDistance = (km: number): string => `${formatPrecise(distanceIn(km))} ${distanceUnit()}`;

/** Rounds to what a form shows: one decimal for weight, two for distance. */
export function roundTo(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

/**
 * A number typed into a form, back to kg or km. If it is exactly what the form showed for the stored
 * value, the stored value is kept: opening a workout in lb and saving it unchanged must not move
 * 62.5 kg to 62.49 kg (and so make a new "record").
 */
export function weightFromForm(typed: number, stored?: number | null): number {
  if (stored != null && roundTo(weightIn(stored), 1) === typed) return stored;
  return roundTo(weightToKg(typed), 2);
}

export function distanceFromForm(typed: number, stored?: number | null): number {
  if (stored != null && roundTo(distanceIn(stored), 2) === typed) return stored;
  return roundTo(distanceToKm(typed), 3);
}

/** A stored kg value as a form shows it. */
export const weightForForm = (kg: number | null | undefined): number | null => (kg == null ? null : roundTo(weightIn(kg), 1));
export const distanceForForm = (km: number | null | undefined): number | null => (km == null ? null : roundTo(distanceIn(km), 2));
