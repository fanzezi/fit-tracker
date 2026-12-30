import { daysAgo, monthGrid, shiftMonth, startOfWeek } from './calendar';
import { describeValues, formatCompact } from '../shared/format';

describe('calendar helpers', () => {
  it('builds full Monday-to-Sunday weeks around a month', () => {
    const days = monthGrid({ year: 2026, month: 12 });

    expect(days.length).toBe(35);
    expect(days[0]).toEqual({ date: '2026-11-30', day: 30, inMonth: false }); // a Monday
    expect(days.at(-1)).toEqual({ date: '2027-01-03', day: 3, inMonth: false }); // a Sunday
    expect(days.filter((d) => d.inMonth).length).toBe(31);
  });

  it('needs six rows for a month that starts on a Sunday', () => {
    // March 2026 starts on a Sunday and has 31 days.
    expect(monthGrid({ year: 2026, month: 3 }).length).toBe(42);
  });

  it('finds the Monday of a week, across a month boundary', () => {
    expect(startOfWeek('2026-12-17')).toBe('2026-12-14');
    expect(startOfWeek('2026-12-14')).toBe('2026-12-14');
    expect(startOfWeek('2026-11-01')).toBe('2026-10-26'); // Sunday
  });

  it('moves between months and years', () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('says how long ago a day was', () => {
    expect(daysAgo('2026-12-17', '2026-12-17')).toBe('Today');
    expect(daysAgo('2026-12-16', '2026-12-17')).toBe('Yesterday');
    expect(daysAgo('2026-12-10', '2026-12-17')).toBe('7 days ago');
    expect(daysAgo('2026-11-26', '2026-12-17')).toBe('3 weeks ago');
  });
});

describe('number formatting', () => {
  it('describes exercise values in one line', () => {
    expect(describeValues({ sets: 4, reps: 8, weightKg: 62.5 })).toBe('4 × 8 · 62.5 kg');
    expect(describeValues({ distanceKm: 5.2, durationMinutes: 31 })).toBe('5.2 km · 31 min');
    expect(describeValues({ distanceKm: 1.782, durationMinutes: 13.18 })).toBe('1.78 km · 13:11 min');
    expect(describeValues({})).toBe('');
  });

  it('keeps small totals in full and shortens big ones', () => {
    expect(formatCompact(1284)).toBe('1,284');
    expect(formatCompact(10670)).toBe('10.7K');
  });
});
