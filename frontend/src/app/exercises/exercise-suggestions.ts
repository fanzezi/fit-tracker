import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RoutineType } from '../routines/routine.models';
import { formatShortDate } from '../shared/format';
import { ExerciseSummary } from './exercise.models';

/** Well-known exercises per type, for names you haven't logged yet. */
export const COMMON_EXERCISES: Record<RoutineType, string[]> = {
  Gym: [
    'Bench press', 'Incline bench press', 'Dumbbell bench press', 'Overhead press', 'Dumbbell shoulder press',
    'Lateral raise', 'Squat', 'Front squat', 'Goblet squat', 'Leg press', 'Lunges', 'Bulgarian split squat',
    'Deadlift', 'Romanian deadlift', 'Hip thrust', 'Leg curl', 'Leg extension', 'Calf raise', 'Pull-ups',
    'Chin-ups', 'Lat pulldown', 'Barbell row', 'Dumbbell row', 'Seated cable row', 'Face pull', 'Bicep curl',
    'Hammer curl', 'Tricep pushdown', 'Skull crushers', 'Dips', 'Push-ups', 'Plank', 'Crunches',
    'Hanging leg raise', 'Russian twist', 'Kettlebell swing',
  ],
  Yoga: [
    'Sun salutation', 'Downward dog', 'Upward dog', 'Child’s pose', 'Cat-cow', 'Warrior I', 'Warrior II',
    'Warrior III', 'Triangle pose', 'Tree pose', 'Chair pose', 'Cobra', 'Bridge pose', 'Pigeon pose',
    'Seated forward fold', 'Boat pose', 'Crow pose', 'Plank pose', 'Savasana', 'Breathing',
  ],
  Running: [
    'Easy run', 'Long run', 'Tempo run', 'Intervals', 'Hill repeats', 'Fartlek', 'Recovery run', 'Race',
    '5K', 'Treadmill run', 'Trail run', 'Warm-up', 'Cool-down',
  ],
  Other: [
    'Stretching', 'Foam rolling', 'Walking', 'Hiking', 'Cycling', 'Spinning', 'Swimming', 'Rowing',
    'Elliptical', 'Jump rope', 'Climbing', 'Pilates', 'Boxing', 'HIIT', 'Mobility', 'Dancing',
  ],
};

export interface ExerciseSuggestion {
  name: string;
  /** For ones you've logged: "6 times · last 17 Dec". */
  detail: string | null;
  /** The name split around what was typed, to show it in bold. */
  parts: { text: string; match: boolean }[];
}

const key = (name: string) => name.trim().toLowerCase();

/** 0: the name starts with it, 1: a word in it does, 2: it's somewhere inside. Null: no match. */
function rank(name: string, query: string): number | null {
  const n = key(name);
  if (!query) return 0;
  if (n.startsWith(query)) return 0;
  const at = n.indexOf(query);
  if (at < 0) return null;
  return /[\s\-(/]/.test(n[at - 1]) ? 1 : 2;
}

function split(name: string, query: string): ExerciseSuggestion['parts'] {
  const at = query ? name.toLowerCase().indexOf(query) : -1;
  if (at < 0) return [{ text: name, match: false }];
  return [
    { text: name.slice(0, at), match: false },
    { text: name.slice(at, at + query.length), match: true },
    { text: name.slice(at + query.length), match: false },
  ].filter((p) => p.text);
}

/**
 * Names to offer for what was typed: yours first (this type first, then the most logged), then common
 * ones for the type. With nothing typed: just your most logged of this type.
 * Names already in the list (`taken`) and the exact name typed are left out.
 */
export function suggestExercises(
  typed: string,
  type: RoutineType,
  mine: ExerciseSummary[],
  taken: string[] = [],
  limit = 6,
): ExerciseSuggestion[] {
  const query = key(typed);
  const skip = new Set([...taken.map(key), query]);

  const yours = mine
    .map((e) => ({ e, r: rank(e.name, query) }))
    .filter((x): x is { e: ExerciseSummary; r: number } => x.r !== null && !skip.has(key(x.e.name)))
    .filter((x) => query || x.e.type === type)
    .sort(
      (a, b) =>
        a.r - b.r ||
        Number(b.e.type === type) - Number(a.e.type === type) ||
        b.e.timesLogged - a.e.timesLogged ||
        b.e.lastDate.localeCompare(a.e.lastDate),
    )
    .map(({ e }) => ({
      name: e.name,
      detail: `${e.timesLogged === 1 ? 'once' : `${e.timesLogged} times`} · last ${formatShortDate(e.lastDate)}`,
      parts: split(e.name, query),
    }));

  const known = new Set([...skip, ...mine.map((e) => key(e.name))]);
  const common = query
    ? COMMON_EXERCISES[type]
        .map((name, i) => ({ name, i, r: rank(name, query) }))
        .filter((x): x is { name: string; i: number; r: number } => x.r !== null && !known.has(key(x.name)))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map(({ name }) => ({ name, detail: null, parts: split(name, query) }))
    : [];

  return [...yours, ...common].slice(0, limit);
}

/** The exercises you've logged, for suggestions. Each form fetches them once, the first time a name box is used. */
@Injectable({ providedIn: 'root' })
export class ExerciseNames {
  private readonly http = inject(HttpClient);

  /** Never fails: without your history, the common names still work. */
  async load(): Promise<ExerciseSummary[]> {
    try {
      return await firstValueFrom(this.http.get<ExerciseSummary[]>('/api/exercises'));
    } catch {
      return [];
    }
  }
}
