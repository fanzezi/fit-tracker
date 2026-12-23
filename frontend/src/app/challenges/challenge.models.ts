import { IconName } from '../shared/icon';
import { formatCompact, formatNumber } from '../shared/format';
import { distanceIn, distanceToKm, distanceUnit, roundTo, weightIn, weightToKg, weightUnit } from '../shared/units';

export type ChallengeMetric = 'Workouts' | 'ActiveDays' | 'DistanceKm' | 'Minutes' | 'VolumeKg' | 'MoodDays';

/** Mirrors backend/FitTrack.Api/Challenges/ChallengeEndpoints.cs. Distances in km, weights in kg. */
export interface Challenge {
  month: string;
  metric: ChallengeMetric;
  target: number;
  value: number;
  completedOn: string | null;
}

export interface ChallengeSuggestion {
  metric: ChallengeMetric;
  target: number;
  basis: 'YourMonths' | 'Starter';
}

export interface ChallengesState {
  month: string;
  daysInMonth: number;
  today: string;
  canChangeUntil: string;
  canChange: boolean;
  current: Challenge | null;
  suggestions: ChallengeSuggestion[];
  past: Challenge[];
}

interface MetricInfo {
  icon: IconName;
  /** What you're asked to do, for the picker: "Work out", "Run, walk or ride". */
  verb: string;
  /** A number in the user's units, and the word after it, chosen by the target ("12" + "workouts", "1.5K" + "kg"). */
  number: (value: number, target: number) => string;
  unit: (target: number) => string;
  /** The unit in the "Set your own" box. */
  inputUnit: () => string;
  /** Typed number (user's units) to what the API stores, and back. */
  toApi: (typed: number) => number;
  toInput: (stored: number) => number;
  step: number;
}

const hours = (t: number) => t >= 120 && t % 60 === 0;
const count = (one: string, many: string) => ({ number: (v: number) => formatNumber(v), unit: (t: number) => (t === 1 ? one : many) });

export const CHALLENGE_METRICS: Record<ChallengeMetric, MetricInfo> = {
  Workouts: {
    icon: 'activity',
    verb: 'Work out',
    ...count('workout', 'workouts'),
    inputUnit: () => 'workouts',
    toApi: (v) => Math.round(v),
    toInput: (v) => v,
    step: 1,
  },
  ActiveDays: {
    icon: 'calendar',
    verb: 'Be active',
    ...count('active day', 'active days'),
    inputUnit: () => 'days',
    toApi: (v) => Math.round(v),
    toInput: (v) => v,
    step: 1,
  },
  DistanceKm: {
    icon: 'map-pin',
    verb: 'Run, walk or ride',
    number: (v) => formatNumber(roundTo(distanceIn(v), 1)),
    unit: distanceUnit,
    inputUnit: distanceUnit,
    toApi: (v) => roundTo(distanceToKm(v), 2),
    toInput: (v) => roundTo(distanceIn(v), 1),
    step: 1,
  },
  Minutes: {
    icon: 'timer',
    verb: 'Train for',
    number: (v, t) => formatNumber(hours(t) ? roundTo(v / 60, 1) : Math.round(v)),
    unit: (t) => (hours(t) ? 'hours' : 'minutes'),
    inputUnit: () => 'minutes',
    toApi: (v) => Math.round(v),
    toInput: (v) => v,
    step: 10,
  },
  VolumeKg: {
    icon: 'weight',
    verb: 'Lift',
    number: (v) => formatCompact(Math.round(weightIn(v))),
    unit: weightUnit,
    inputUnit: weightUnit,
    toApi: (v) => Math.round(weightToKg(v)),
    toInput: (v) => Math.round(weightIn(v)),
    step: 100,
  },
  MoodDays: {
    icon: 'smile',
    verb: 'Check in your mood',
    ...count('day', 'days'),
    inputUnit: () => 'days',
    toApi: (v) => Math.round(v),
    toInput: (v) => v,
    step: 1,
  },
};

export const CHALLENGE_METRIC_LIST = Object.keys(CHALLENGE_METRICS) as ChallengeMetric[];

/** "December" for "2026-12-01". */
export function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long' });
}

/** "12 workouts", "50 km", "10K kg". */
export function amountOf(metric: ChallengeMetric, target: number): string {
  const info = CHALLENGE_METRICS[metric];
  return `${info.number(target, target)} ${info.unit(target)}`;
}

export const challengeAmount = (c: Pick<Challenge, 'metric' | 'target'>) => amountOf(c.metric, c.target);

export const challengeIcon = (metric: ChallengeMetric) => CHALLENGE_METRICS[metric].icon;

/** "8 of 12 workouts", "32.5 of 50 km". */
export function challengeProgressText(c: Pick<Challenge, 'metric' | 'value' | 'target'>): string {
  const info = CHALLENGE_METRICS[c.metric];
  return `${info.number(c.value, c.target)} of ${info.number(c.target, c.target)} ${info.unit(c.target)}`;
}

export interface Pace {
  percent: number;
  daysLeft: number;
  /** Done, on pace, or how far behind (in the metric's words: "2 workouts"). */
  state: 'done' | 'ahead' | 'behind';
  behindBy: string | null;
  /** About how much a week it takes from here: "3 workouts a week". */
  perWeek: string | null;
}

/** Where you stand on day `today` of a month with `daysInMonth` days. */
export function paceOf(c: Challenge, today: string, daysInMonth: number): Pace {
  const day = Number(today.slice(8, 10));
  const percent = c.completedOn ? 100 : Math.min(99, Math.floor((c.value / c.target) * 100));
  const daysLeft = daysInMonth - day; // not counting today
  if (c.completedOn) return { percent, daysLeft, state: 'done', behindBy: null, perWeek: null };

  // Expected by the end of today, on an even pace.
  const expected = (c.target * day) / daysInMonth;
  const left = c.target - c.value;
  const weeks = Math.max(1, (daysLeft + 1) / 7);
  const perWeek = amountOf(c.metric, niceUp(c.metric, left / weeks));
  if (c.value >= expected) return { percent, daysLeft, state: 'ahead', behindBy: null, perWeek: `${perWeek} a week` };
  return { percent, daysLeft, state: 'behind', behindBy: amountOf(c.metric, niceUp(c.metric, expected - c.value)), perWeek: `${perWeek} a week` };
}

/** Rounded up so "behind by" and "a week" read well and never undersell what's needed. */
function niceUp(metric: ChallengeMetric, value: number): number {
  switch (metric) {
    case 'DistanceKm':
      return Math.ceil(distanceIn(value) * 10) / 10 / distanceIn(1);
    case 'Minutes':
      return Math.ceil(value / 5) * 5;
    case 'VolumeKg':
      return Math.ceil(value / 100) * 100;
    default:
      return Math.ceil(value);
  }
}
