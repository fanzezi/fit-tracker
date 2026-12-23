import { addDays, localDate } from '../mood/mood.models';

/** Calendar helpers. Weeks start on Monday. Dates are local "YYYY-MM-DD" strings. */

export interface CalendarDay {
  date: string;
  day: number;
  inMonth: boolean;
}

export interface YearMonth {
  year: number;
  /** 1–12 */
  month: number;
}

export function monthOf(isoDate: string): YearMonth {
  const [year, month] = isoDate.split('-').map(Number);
  return { year, month };
}

export function shiftMonth({ year, month }: YearMonth, delta: number): YearMonth {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

/** Monday on or before the given day. */
export function startOfWeek(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const weekday = (new Date(y, m - 1, d).getDay() + 6) % 7; // Monday = 0
  return addDays(isoDate, -weekday);
}

/** Full weeks (Mon–Sun) covering the month: 4 to 6 rows of 7 days. */
export function monthGrid({ year, month }: YearMonth): CalendarDay[] {
  const first = localDate(new Date(year, month - 1, 1));
  const last = localDate(new Date(year, month, 0));
  const start = startOfWeek(first);
  const end = addDays(startOfWeek(last), 6);

  const days: CalendarDay[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const [y, m, d] = date.split('-').map(Number);
    days.push({ date, day: d, inMonth: y === year && m === month });
  }
  return days;
}

/** "2 days ago", "Today", "Yesterday", "3 weeks ago" … */
export function daysAgo(isoDate: string, today = localDate()): string {
  const toDay = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86_400_000;
  };
  const diff = toDay(today) - toDay(isoDate);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 14) return `${diff} days ago`;
  if (diff < 60) return `${Math.floor(diff / 7)} weeks ago`;
  return `${Math.floor(diff / 30)} months ago`;
}
