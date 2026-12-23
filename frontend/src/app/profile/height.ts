import { roundTo } from '../shared/units';

const CM_PER_IN = 2.54;

/** 180 cm → 5 ft 10.9 in. */
export function toFeetInches(cm: number): { feet: number; inches: number } {
  const total = cm / CM_PER_IN;
  let feet = Math.floor(total / 12);
  let inches = roundTo(total - feet * 12, 1);
  if (inches >= 12) {
    feet += 1;
    inches = 0;
  }
  return { feet, inches };
}

/** 5 ft 11 in → 180.3 cm. Null when both are empty. */
export function fromFeetInches(feet: number | null, inches: number | null): number | null {
  if (feet == null && inches == null) return null;
  return roundTo(((feet ?? 0) * 12 + (inches ?? 0)) * CM_PER_IN, 1);
}

export const MIN_HEIGHT_CM = 50;
export const MAX_HEIGHT_CM = 275;

export function heightError(cm: number | null, imperial: boolean): string | null {
  if (cm === null || (cm >= MIN_HEIGHT_CM && cm <= MAX_HEIGHT_CM)) return null;
  return imperial ? 'Height must be between 1 ft 8 in and 9 ft.' : 'Height must be between 50 and 275 cm.';
}
