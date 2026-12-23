import { IconName } from '../shared/icon';
import { CHALLENGE_METRICS, ChallengeMetric, amountOf, monthName } from '../challenges/challenge.models';
import { formatCompact, formatNumber } from '../shared/format';
import { distanceIn, distanceUnit, weightIn, weightUnit } from '../shared/units';

export type AchievementMetric =
  | 'Workouts'
  | 'StreakDays'
  | 'ActiveWeeks'
  | 'DistanceKm'
  | 'VolumeKg'
  | 'Minutes'
  | 'WorkoutTypes'
  | 'Exercises'
  | 'Records'
  | 'GoalWeeks'
  | 'GoalStreak'
  | 'ProgramWorkouts'
  | 'ProgramsCompleted'
  | 'FocusWorkouts'
  | 'MoodDays'
  | 'MoodStreak'
  | 'Weekends'
  | 'Comebacks'
  /** A completed monthly challenge: one per month, so not in the fixed list. */
  | 'Challenge';

/** As the API sends it. Distances are in km and weights in kg; the app shows them in the user's units. */
export interface Achievement {
  key: string;
  metric: AchievementMetric;
  target: number;
  /** How far along you are (for streaks: your best). */
  value: number;
  achievedOn: string | null;
  /** Reached, but not celebrated yet. */
  isNew: boolean;
  /** For a completed monthly challenge: its month (first day) and what it counted. */
  month?: string;
  challenge?: ChallengeMetric;
}

export type AchievementGroup = 'Milestones' | 'Consistency' | 'Variety' | 'Progress' | 'Wellbeing' | 'Monthly';

export const ACHIEVEMENT_GROUPS: { id: AchievementGroup; hint: string }[] = [
  { id: 'Milestones', hint: 'Workouts, distance, weight and time, all added up' },
  { id: 'Consistency', hint: 'Showing up, again and again' },
  { id: 'Variety', hint: 'Trying different things' },
  { id: 'Progress', hint: 'Records, goals, programs and focus mode' },
  { id: 'Wellbeing', hint: 'Checking in on how you feel' },
];

interface MetricInfo {
  group: AchievementGroup;
  icon: IconName;
  title: (target: number) => string;
  /** What it takes, in a short sentence. */
  description: (target: number) => string;
  /** "12 of 25". */
  progress: (value: number, target: number) => string;
}

const n = formatNumber;
const times = (v: number, t: number) => `${n(v)} of ${n(t)}`;
const best = (unit: string) => (v: number) => `best ${n(v)} ${unit}`;
const dist = (km: number) => formatNumber(Math.round(distanceIn(km) * 10) / 10);
const kg = (value: number) => formatCompact(Math.round(weightIn(value)));

const INFO: Record<Exclude<AchievementMetric, 'Challenge'>, MetricInfo> = {
  Workouts: {
    group: 'Milestones',
    icon: 'activity',
    title: (t) => (t === 1 ? 'First workout' : `${n(t)} workouts`),
    description: (t) => (t === 1 ? 'Log your first workout.' : `Log ${n(t)} workouts.`),
    progress: times,
  },
  DistanceKm: {
    group: 'Milestones',
    icon: 'map-pin',
    title: (t) => (t === 42.2 ? 'A marathon in total' : `${formatCompact(Math.round(distanceIn(t)))} ${distanceUnit()} covered`),
    description: (t) => `Cover ${dist(t)} ${distanceUnit()} in all your workouts together.`,
    progress: (v, t) => `${dist(v)} of ${dist(t)} ${distanceUnit()}`,
  },
  VolumeKg: {
    group: 'Milestones',
    icon: 'weight',
    title: (t) => `${kg(t)} ${weightUnit()} lifted`,
    description: (t) => `Lift ${kg(t)} ${weightUnit()} in total (weight × reps, all sets).`,
    progress: (v, t) => `${kg(v)} of ${kg(t)} ${weightUnit()}`,
  },
  Minutes: {
    group: 'Milestones',
    icon: 'timer',
    title: (t) => `${n(t / 60)} hours timed`,
    description: (t) => `Log ${n(t / 60)} hours of timed exercise.`,
    progress: (v, t) => `${n(Math.round(v / 6) / 10)} of ${n(t / 60)} h`,
  },
  StreakDays: {
    group: 'Consistency',
    icon: 'flame',
    title: (t) => `${t} days in a row`,
    description: (t) => `Work out ${t} days in a row.`,
    progress: best('days'),
  },
  ActiveWeeks: {
    group: 'Consistency',
    icon: 'calendar',
    title: (t) => `${t} weeks in a row`,
    description: (t) => `Work out at least once a week for ${t} weeks in a row.`,
    progress: best('weeks'),
  },
  Weekends: {
    group: 'Consistency',
    icon: 'sun',
    title: () => 'Weekend warrior',
    description: () => 'Work out on both Saturday and Sunday of one weekend.',
    progress: times,
  },
  Comebacks: {
    group: 'Consistency',
    icon: 'repeat',
    title: () => 'The comeback',
    description: () => 'Get back to it after two weeks or more without a workout.',
    progress: times,
  },
  WorkoutTypes: {
    group: 'Variety',
    icon: 'rainbow',
    title: () => 'All-rounder',
    description: () => 'Log every type of workout: gym, yoga, running and other.',
    progress: (v, t) => `${n(v)} of ${n(t)} types`,
  },
  Exercises: {
    group: 'Variety',
    icon: 'compass',
    title: (t) => `${t} different exercises`,
    description: (t) => `Log ${t} different exercises.`,
    progress: times,
  },
  Records: {
    group: 'Progress',
    icon: 'trophy',
    title: (t) => (t === 1 ? 'First record' : `${n(t)} records`),
    description: (t) => (t === 1 ? 'Beat one of your personal records.' : `Beat your personal records ${n(t)} times.`),
    progress: times,
  },
  GoalWeeks: {
    group: 'Progress',
    icon: 'target',
    title: (t) => (t === 1 ? 'Goal reached' : `${n(t)} goal weeks`),
    description: (t) => (t === 1 ? 'Reach a weekly goal.' : `Reach your weekly goals ${n(t)} times.`),
    progress: times,
  },
  GoalStreak: {
    group: 'Progress',
    icon: 'target',
    title: (t) => `On target ${t} weeks running`,
    description: (t) => `Reach one goal ${t} weeks in a row.`,
    progress: best('weeks'),
  },
  ProgramWorkouts: {
    group: 'Progress',
    icon: 'clipboard',
    title: (t) => (t === 1 ? 'Following the plan' : `${n(t)} program days`),
    description: (t) => (t === 1 ? 'Do a day of a program.' : `Do ${n(t)} program days.`),
    progress: times,
  },
  ProgramsCompleted: {
    group: 'Progress',
    icon: 'graduation',
    title: () => 'Program complete',
    description: () => 'Do every day of a program.',
    progress: times,
  },
  FocusWorkouts: {
    group: 'Progress',
    icon: 'search',
    title: (t) => (t === 1 ? 'In the zone' : `${n(t)} focused workouts`),
    description: (t) => (t === 1 ? 'Log a workout set by set in focus mode.' : `Log ${n(t)} workouts in focus mode.`),
    progress: times,
  },
  MoodDays: {
    group: 'Wellbeing',
    icon: 'smile',
    title: (t) => (t === 1 ? 'How are you?' : `${n(t)} mood check-ins`),
    description: (t) => (t === 1 ? 'Log your mood.' : `Log your mood on ${n(t)} days.`),
    progress: times,
  },
  MoodStreak: {
    group: 'Wellbeing',
    icon: 'sun-cloud',
    title: (t) => `Mood ${t} days running`,
    description: (t) => `Log your mood ${t} days in a row.`,
    progress: best('days'),
  },
};

type Named = Pick<Achievement, 'metric' | 'target'> & Partial<Pick<Achievement, 'month' | 'challenge'>>;

/** A completed monthly challenge, rather than one of the fixed achievements. */
export const isChallenge = (a: Pick<Achievement, 'metric'>) => a.metric === 'Challenge';

export const achievementGroup = (a: Pick<Achievement, 'metric'>): AchievementGroup =>
  a.metric === 'Challenge' ? 'Monthly' : INFO[a.metric].group;

/** "December challenge" for a completed challenge. */
export const achievementTitle = (a: Named) =>
  a.metric === 'Challenge' ? `${a.month ? monthName(a.month) : 'Monthly'} challenge` : INFO[a.metric].title(a.target);

export const achievementDescription = (a: Named) =>
  a.metric === 'Challenge'
    ? `${a.challenge ? CHALLENGE_METRICS[a.challenge].verb + ': ' + amountOf(a.challenge, a.target) : 'Your monthly challenge'}, done.`
    : INFO[a.metric].description(a.target);

export const achievementProgress = (a: Named & Pick<Achievement, 'value'>) =>
  a.metric === 'Challenge' ? '' : INFO[a.metric].progress(Math.min(a.value, a.target), a.target);

/** The first workout gets a seedling instead of the arm; a challenge, a finish flag. */
export const achievementIcon = (a: Named) =>
  a.metric === 'Challenge' ? 'flag' : a.metric === 'Workouts' && a.target === 1 ? 'sprout' : INFO[a.metric].icon;

/** Up to 99 until reached, so a bar is never full for something still locked. */
export function achievementPercent(a: Pick<Achievement, 'value' | 'target' | 'achievedOn'>): number {
  if (a.achievedOn) return 100;
  return Math.min(99, Math.floor((a.value / a.target) * 100));
}

/** Reached ones, newest first (bigger targets first on the same day). */
export function unlockedNewestFirst(all: Achievement[]): Achievement[] {
  return all
    .filter((a) => a.achievedOn)
    .sort((a, b) => b.achievedOn!.localeCompare(a.achievedOn!) || b.target - a.target);
}

/** The closest locked one of each kind you have started on, closest first. */
export function nextUp(all: Achievement[], count: number): Achievement[] {
  const seen = new Set<AchievementMetric>();
  return all
    .filter((a) => !isChallenge(a) && !a.achievedOn && a.value > 0 && !seen.has(a.metric) && seen.add(a.metric))
    .sort((a, b) => achievementPercent(b) - achievementPercent(a))
    .slice(0, count);
}
