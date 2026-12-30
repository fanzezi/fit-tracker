import { RoutineType } from '../routines/routine.models';

/** Mirrors backend/internal/api/garmin.go */

/** `linked`: it is a workout you had already logged. */
export type GarminStatus = 'new' | 'imported' | 'linked' | 'skipped';

export interface GarminActivity {
  id: string;
  date: string;
  /** The title at Garmin. */
  name: string;
  /** "Trail running" */
  kind: string;
  type: RoutineType;
  distanceKm: number | null;
  durationMinutes: number | null;
  status: GarminStatus;
  workoutId: string | null;
  /** False for strength training: Garmin doesn't give the sets. */
  canImport: boolean;
  /** For a new one: workouts of that day it may be. */
  sameDay: { id: string; name: string }[];
}

export interface GarminPage {
  activities: GarminActivity[];
  /** Where the older ones start; null when these were the last. */
  next: number | null;
}

export type GarminResult = Pick<GarminActivity, 'status' | 'workoutId'>;

/** `automatic`: new runs are imported when the app opens. */
export interface GarminSettings {
  /** People can connect Garmin here. */
  enabled: boolean;
  /** You did: FitTrack has your key. The API never gives the key itself back. */
  connected: boolean;
  automatic: boolean;
}

/** What a sync did. */
export interface GarminSynced {
  /** The new workouts, newest first. */
  imported: { id: string; name: string }[];
  /** Runs on a day with a workout they may be: you say which. */
  waiting: number;
  /** Garmin doesn't accept the key any more. */
  refused: boolean;
}
