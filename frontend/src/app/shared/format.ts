import { formatDistance, formatWeight } from './units';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

/** 1,284 · 12.9K · 4.2M — for stat tiles. Under 10,000 stays in full. */
export function formatCompact(value: number): string {
  return Math.abs(value) < 10_000 ? plain.format(value) : compact.format(value);
}

/** 1,284.5 — for tables and labels. */
export function formatNumber(value: number): string {
  return plain.format(value);
}

/** "4 × 8 · 62.5 kg", "5.5 km · 32 min" — what an exercise's numbers say, in one line. */
export function describeValues(v: {
  sets?: number | null;
  reps?: number | null;
  weightKg?: number | null;
  distanceKm?: number | null;
  durationMinutes?: number | null;
}): string {
  const parts: string[] = [];
  if (v.sets != null && v.reps != null) parts.push(`${v.sets} × ${v.reps}`);
  else if (v.sets != null) parts.push(`${v.sets} sets`);
  else if (v.reps != null) parts.push(`${v.reps} reps`);
  if (v.weightKg != null) parts.push(formatWeight(v.weightKg));
  if (v.distanceKm != null) parts.push(formatDistance(v.distanceKm));
  if (v.durationMinutes != null) parts.push(`${formatNumber(v.durationMinutes)} min`);
  return parts.join(' · ');
}

/** "1 Nov" (or "1 Nov 2024" when not this year) for a yyyy-MM-dd day. */
export function formatShortDate(day: string, today = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(y !== today.getFullYear() ? { year: 'numeric' } : {}),
  });
}
