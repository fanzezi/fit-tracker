import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { localDate } from '../mood/mood.models';
import { Stats, WorkoutSummary } from '../workouts/workout.models';
import { StatsPage } from './stats-page';

describe('StatsPage', () => {
  let fixture: ComponentFixture<StatsPage>;
  let http: HttpTestingController;

  const today = localDate();
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';

  const pushDay: WorkoutSummary = {
    id: 'w1',
    date: today,
    name: 'Push day',
    type: 'Gym',
    routineId: null,
    exerciseCount: 2,
    volumeKg: 2000,
    distanceKm: 0,
    durationMinutes: 0,
  };

  const stats: Stats = {
    totalWorkouts: 7,
    workoutsLast7Days: 3,
    workoutsThisMonth: 6,
    activeDaysThisWeek: 3,
    totalSets: 28,
    totalReps: 248,
    totalVolumeKg: 10670,
    totalDistanceKm: 15.2,
    totalDurationMinutes: 113,
    lastWorkout: { id: 'w1', date: today, name: 'Push day', type: 'Gym' },
    byType: [
      { type: 'Gym', count: 4 },
      { type: 'Yoga', count: 1 },
      { type: 'Running', count: 2 },
      { type: 'Other', count: 0 },
    ],
    weekly: Array.from({ length: 12 }, (_, i) => ({ weekStart: `2026-10-${String(i + 1).padStart(2, '0')}`, count: i === 11 ? 3 : 0 })),
    exercises: [
      {
        name: 'Bench press',
        timesLogged: 4,
        lastDate: today,
        lastSets: 4,
        lastReps: 8,
        lastWeightKg: 62.5,
        bestWeightKg: 62.5,
        totalVolumeKg: 7520,
        lastDistanceKm: null,
        lastDurationMinutes: null,
      },
    ],
  };


  async function setup(answer: { stats: Stats; workouts: WorkoutSummary[] }) {
    TestBed.configureTestingModule({
      imports: [StatsPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(StatsPage);
    fixture.detectChanges();
    TestBed.tick();

    http.expectOne(`/api/stats?today=${today}`).flush(answer.stats);
    http.expectOne((r) => r.url.startsWith('/api/workouts?from=')).flush(answer.workouts);
    http.expectOne((r) => r.url.startsWith('/api/mood?from=')).flush([{ date: today, score: 4, note: null, updatedAt: '' }]);
    await fixture.whenStable();
  }

  afterEach(() => http.verify());

  it('shows the headline totals', async () => {
    await setup({ stats, workouts: [pushDay] });

    const values = Array.from(el().querySelectorAll('.metric-value')).map((t) => t.textContent?.replace(/\s+/g, ' ').trim());
    expect(values).toEqual(['7', '28', '10.7K kg', '15.2 km']);
    expect(text()).toContain('3 in the last 7 days');
  });
  it('marks workouts and moods on the calendar and lists the chosen day', async () => {
    await setup({ stats, workouts: [pushDay] });

    const todayCell = el().querySelector<HTMLButtonElement>('.day.today')!;
    expect(todayCell.getAttribute('aria-label')).toContain('1 workout');
    expect(todayCell.getAttribute('aria-label')).toContain('mood Good');
    expect(todayCell.querySelector('.chip-name')?.textContent).toBe('Push day');
    expect(el().querySelector('.day-detail')?.textContent).toContain('2 exercises · 2,000 kg lifted');

    // Another day of the same month: nothing logged. (A day of the next or previous month would switch months.)
    const other = el().querySelector<HTMLButtonElement>('.day:not(.today):not(.outside)')!;
    other.click();
    await fixture.whenStable();
    expect(el().querySelector('.day-detail')?.textContent).toContain('No workouts this day.');
  });
  it('switches the weekly chart to a table', async () => {
    await setup({ stats, workouts: [pushDay] });

    expect(el().querySelectorAll('.bar').length).toBe(1); // only weeks with workouts get a bar
    const toggle = Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.includes('Show table'))!;
    toggle.click();
    await fixture.whenStable();

    expect(el().querySelectorAll('.chart tbody tr').length).toBe(12);
  });

  it('opens the calendar on the day asked for', async () => {
    TestBed.configureTestingModule({
      imports: [StatsPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(StatsPage);
    fixture.componentRef.setInput('date', '2026-03-14');
    fixture.detectChanges();
    TestBed.tick();

    http.expectOne(`/api/stats?today=${today}`).flush(stats);
    // The calendar starts on this month, then moves to the asked-for day's month (cancelling those requests).
    http.match((r) => /^\/api\/(workouts|mood)\?from=/.test(r.url) && !r.url.includes('from=2026-02-23'));
    http.expectOne((r) => r.url.startsWith('/api/workouts?from=2026-02-23')).flush([]);
    http.expectOne((r) => r.url.startsWith('/api/mood?from=2026-02-23')).flush([]);
    await fixture.whenStable();

    expect(el().querySelector('#calendar-title')?.textContent).toBe('March 2026');
    expect(el().querySelector('.day-detail h3')?.textContent).toBe('Saturday, March 14');
  });
});
