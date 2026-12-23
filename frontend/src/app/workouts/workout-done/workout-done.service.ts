import { Injectable, signal } from '@angular/core';
import { ChallengeMetric } from '../../challenges/challenge.models';
import { GoalMetric } from '../../goals/goal.models';
import { NewRecord } from '../../records/record.models';
import { RoutineType } from '../../routines/routine.models';
import { WorkoutDetail } from '../workout.models';

/** A workout just logged or finished, for the "Good job!" screen. */
export interface DoneWorkout {
  id: string;
  name: string;
  records: NewRecord[];
}

/** How the workout moved a weekly goal (GET /api/workouts/{id}/impact). */
export interface GoalImpact {
  goalId: string;
  metric: GoalMetric;
  type: RoutineType | null;
  target: number;
  /** Monday of the week it counts in, yyyy-MM-dd. */
  weekStart: string;
  before: number;
  after: number;
  justReached: boolean;
  /** Weeks reached in a row up to now, with this workout. */
  streak: number;
}

export interface ChallengeImpact {
  month: string;
  metric: ChallengeMetric;
  target: number;
  before: number;
  after: number;
  justCompleted: boolean;
}

/** Only what the workout moved: goals and the challenge it adds nothing to are left out. */
export interface WorkoutImpact {
  goals: GoalImpact[];
  challenge: ChallengeImpact | null;
}

/**
 * Carries a just-saved workout to the "Good job!" screen (in the shell), which shows it once.
 * Kept in memory only: reloading the page doesn't celebrate again.
 */
@Injectable({ providedIn: 'root' })
export class WorkoutDoneService {
  readonly current = signal<DoneWorkout | null>(null);

  /** Call after logging a new workout or finishing one in focus mode (not after edits). */
  celebrate(workout: Pick<WorkoutDetail, 'id' | 'name' | 'records'>): void {
    this.current.set({ id: workout.id, name: workout.name, records: workout.records ?? [] });
  }

  dismiss(): void {
    this.current.set(null);
  }
}
