/** Mirrors backend/FitTrack.Api/Mood/MoodEndpoints.cs */
export interface MoodEntry {
  /** Local calendar day, "YYYY-MM-DD". */
  date: string;
  score: number;
  note: string | null;
  updatedAt: string;
}

export interface MoodOption {
  score: number;
  label: string;
  color: string;
}

export const MOODS: MoodOption[] = [
  { score: 1, label: 'Awful', color: '#e57373' },
  { score: 2, label: 'Bad', color: '#ffb74d' },
  { score: 3, label: 'Okay', color: '#fff176' },
  { score: 4, label: 'Good', color: '#aed581' },
  { score: 5, label: 'Great', color: '#4caf50' },
];

export const NOTE_MAX = 500;

export function moodFor(score: number): MoodOption {
  return MOODS[score - 1];
}

/**
 * "YYYY-MM-DD" for the user's *local* day.
 * (Not toISOString(): that is UTC, which is the wrong day late in the evening or early morning.)
 */
export function localDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Adds days to a "YYYY-MM-DD" string, staying in local time. */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + days));
}

/** "Today" / "Yesterday", or null for older days (the caller formats those). */
export function relativeDay(isoDate: string, today = localDate()): string | null {
  if (isoDate === today) return 'Today';
  if (isoDate === addDays(today, -1)) return 'Yesterday';
  return null;
}
