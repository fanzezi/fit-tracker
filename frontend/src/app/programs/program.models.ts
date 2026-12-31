import { formatMinutes } from '../shared/format';

/** Mirrors backend/internal/api/programs.go */

export interface ProgramSummary {
  id: string;
  name: string;
  builtIn: boolean;
  dayCount: number;
  exerciseCount: number;
  isActive: boolean;
}

export interface ProgramItem {
  id: string;
  name: string;
  sets: number | null;
  reps: number | null;
  durationMinutes: number | null;
  dropset: boolean;
  /** Items of one day with the same number are done as a superset. */
  supersetGroup: number | null;
}

export interface ProgramDay {
  id: string;
  position: number;
  dayNumber: number;
  name: string;
  items: ProgramItem[];
  /** Only for the program you follow. */
  done: boolean;
}

export interface ProgramDetail {
  id: string;
  name: string;
  builtIn: boolean;
  canDelete: boolean;
  isActive: boolean;
  completedDays: number;
  days: ProgramDay[];
}

export interface ActiveProgram {
  programId: string;
  name: string;
  startedAt: string;
  completedDays: number;
  totalDays: number;
  /** Null once every day is done. */
  nextDay: ProgramDay | null;
}

export interface ProgramDayContext {
  programId: string;
  programName: string;
  totalDays: number;
  day: ProgramDay;
}

/** A run of items to show together: a superset (2+ items) or a single exercise. */
export interface ItemBlock {
  superset: boolean;
  sets: number | null;
  items: ProgramItem[];
}

/** Groups consecutive items of the same superset, keeping the plan's order. */
export function toBlocks(items: ProgramItem[]): ItemBlock[] {
  const blocks: ItemBlock[] = [];
  for (const item of items) {
    const last = blocks.at(-1);
    if (item.supersetGroup != null && last?.superset && last.items[0].supersetGroup === item.supersetGroup) {
      last.items.push(item);
    } else {
      blocks.push({ superset: item.supersetGroup != null, sets: item.sets, items: [item] });
    }
  }
  return blocks;
}

/** "4 × 10", "3 sets" (drop set: reps are up to you), "20 min". */
export function describeItem(item: ProgramItem, inSuperset = false): string {
  if (item.durationMinutes != null) return formatMinutes(item.durationMinutes);
  const reps = item.reps != null ? `${item.reps} reps` : '';
  if (inSuperset) return reps;
  if (item.sets != null && item.reps != null) return `${item.sets} × ${item.reps}`;
  if (item.sets != null) return `${item.sets} sets`;
  return reps;
}

/** "Day 12 · Legs" (the name already says "Day 48" when the plan gave no name). */
export function dayTitle(day: { dayNumber: number; name: string }): string {
  return day.name.toLowerCase() === `day ${day.dayNumber}` ? day.name : `Day ${day.dayNumber} · ${day.name}`;
}
