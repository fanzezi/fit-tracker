import { addDays, localDate, moodFor, relativeDay } from './mood.models';

describe('mood date helpers', () => {
  it('localDate uses the local calendar day, not UTC', () => {
    // 23:30 local on Dec 31: toISOString() could already say Jan 1 in UTC+ zones' opposite.
    expect(localDate(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
    expect(localDate(new Date(2026, 0, 1, 0, 15))).toBe('2026-01-01');
  });

  it('addDays crosses month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29'); // leap year
    expect(addDays('2026-12-17', -29)).toBe('2026-11-18');
  });

  it('relativeDay names today and yesterday only', () => {
    expect(relativeDay('2026-12-17', '2026-12-17')).toBe('Today');
    expect(relativeDay('2026-12-16', '2026-12-17')).toBe('Yesterday');
    expect(relativeDay('2026-12-15', '2026-12-17')).toBeNull();
  });

  it('moodFor maps scores to faces', () => {
    expect(moodFor(1).label).toBe('Awful');
    expect(moodFor(5).label).toBe('Great');
  });
});
