import { IconName } from '../shared/icon';
import { distanceIn, distanceUnit, formatDistance, roundTo } from '../shared/units';
import { RoutineType } from '../routines/routine.models';
import { formatClock, formatMinutes, formatNumber, formatPrecise } from '../shared/format';

/** Mirrors backend/internal/fit/goals.go. Weekly goals: they start over every Monday. */
export type GoalMetric = 'Days' | 'Workouts' | 'DistanceKm' | 'Minutes';

export interface GoalWeek {
  weekStart: string;
  value: number;
  reached: boolean;
}

export interface GoalStatus {
  /** This week; null once the goal has ended. */
  current: GoalWeek | null;
  streak: number;
  bestStreak: number;
  weeksReached: number;
  weeksCounted: number;
  /** Up to 8 weeks, oldest first. */
  recent: GoalWeek[];
}

export interface SaveGoalRequest {
  metric: GoalMetric;
  /** null counts every type of workout. */
  type: RoutineType | null;
  target: number;
  endDate: string | null;
}

export interface Goal extends SaveGoalRequest {
  id: string;
  startDate: string;
  ended: boolean;
  status: GoalStatus;
}

export interface MetricInfo {
  value: GoalMetric;
  label: string;
  icon: IconName;
  /** Shown next to the number field. */
  unit: string;
  min: number;
  max: number;
  step: number;
  suggested: number;
}

export const GOAL_METRICS: Record<GoalMetric, MetricInfo> = {
  Days: { value: 'Days', label: 'Days', icon: 'calendar', unit: 'days a week', min: 1, max: 7, step: 1, suggested: 4 },
  Workouts: { value: 'Workouts', label: 'Workouts', icon: 'activity', unit: 'workouts a week', min: 1, max: 50, step: 1, suggested: 3 },
  DistanceKm: { value: 'DistanceKm', label: 'Distance', icon: 'map-pin', unit: 'km a week', min: 0.1, max: 1000, step: 0.1, suggested: 15 },
  Minutes: { value: 'Minutes', label: 'Time', icon: 'timer', unit: 'minutes a week', min: 1, max: 10080, step: 1, suggested: 90 },
};

export const GOAL_METRIC_LIST = Object.values(GOAL_METRICS);

/** A metric as the goal form shows it: distance in the person's unit (km or miles). */
export function goalMetricInfo(metric: GoalMetric): MetricInfo {
  const info = GOAL_METRICS[metric];
  if (metric !== 'DistanceKm' || distanceUnit() === 'km') return info;
  return { ...info, unit: 'miles a week', max: Math.round(distanceIn(info.max)), suggested: roundTo(distanceIn(info.suggested), 0) };
}

/** Types a metric can be limited to: gym and yoga exercises have no distance. */
export function typesFor(metric: GoalMetric): RoutineType[] {
  return metric === 'DistanceKm' ? ['Running', 'Other'] : ['Gym', 'Yoga', 'Running', 'Other'];
}

const VERB: Record<RoutineType, string> = { Gym: 'Gym', Yoga: 'Yoga', Running: 'Run', Other: 'Other workouts' };

/** "Train 4 days a week", "Run 15 km a week", "Gym 3 times a week". */
export function goalTitle(goal: Pick<Goal, 'metric' | 'type' | 'target'>): string {
  const n = formatNumber(goal.target);
  const amount = {
    Days: `${n} ${goal.target === 1 ? 'day' : 'days'}`,
    Workouts: goal.target === 1 ? 'once' : goal.target === 2 ? 'twice' : `${n} times`,
    DistanceKm: formatDistance(goal.target),
    Minutes: formatMinutes(goal.target),
  }[goal.metric];
  const verb = goal.type ? VERB[goal.type] : goal.metric === 'DistanceKm' ? 'Cover' : 'Train';
  return `${verb} ${amount} a week`;
}

/** "3 of 4 days", "5.5 of 15 km". */
export function goalAmount(goal: Pick<Goal, 'metric' | 'target'>, week: Pick<GoalWeek, 'value'>): string {
  const unit = {
    Days: goal.target === 1 ? 'day' : 'days',
    Workouts: goal.target === 1 ? 'workout' : 'workouts',
    DistanceKm: distanceUnit(),
    Minutes: 'min',
  }[goal.metric];
  const shown = (v: number) =>
    goal.metric === 'DistanceKm' ? formatPrecise(distanceIn(v)) : goal.metric === 'Minutes' ? formatClock(v) : formatNumber(v);
  return `${shown(week.value)} of ${shown(goal.target)} ${unit}`;
}
