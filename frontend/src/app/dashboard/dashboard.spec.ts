import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { localDate } from '../mood/mood.models';
import { ActiveProgram } from '../programs/program.models';
import { OngoingWorkout, Stats, WorkoutDetail, WorkoutSummary } from '../workouts/workout.models';
import { DashboardPage, isNight } from './dashboard';

describe('DashboardPage', () => {
  let fixture: ComponentFixture<DashboardPage>;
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

  const detail: WorkoutDetail = {
    id: 'w1',
    date: today,
    name: 'Push day',
    type: 'Gym',
    routineId: null,
    notes: null,
    items: [{ id: 'i1', name: 'Bench press', actual: { sets: 4, reps: 8, weightKg: 62.5 }, sets: [] }],
    createdAt: '',
    updatedAt: '',
    programDayId: null,
    perSet: false,
    inProgress: false,
    records: [{ exercise: 'Bench press', kind: 'HeaviestWeight', value: 62.5, previous: 60 }],
  };

  const NO_CHALLENGE = { month: '2026-12-01', daysInMonth: 31, today: '2026-12-22', canChangeUntil: '2026-12-07', canChange: false, current: null, suggestions: [], past: [] };

  async function setup(answer: { stats: Stats; workouts: WorkoutSummary[]; program?: ActiveProgram | null; ongoing?: OngoingWorkout | null; detail?: WorkoutDetail }) {
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    TestBed.tick();

    http.expectOne('/api/workouts/live').flush(answer.ongoing ?? null);
    http.expectOne(`/api/goals?today=${today}`).flush([]);
    http.expectOne(`/api/challenges?today=${today}`).flush({ ...NO_CHALLENGE, today });
    http.expectOne('/api/programs/active').flush(answer.program ?? null);
    http.expectOne(`/api/stats?today=${today}`).flush(answer.stats);
    // The last-workout details are requested once the stats have arrived.
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    if (answer.stats.lastWorkout) http.expectOne('/api/workouts/w1').flush(answer.detail ?? detail);
    await fixture.whenStable();
  }

  afterEach(() => http.verify());

  it('shows the last workout with what was done', async () => {
    await setup({ stats, workouts: [pushDay] });

    expect(el().querySelector('.last h2')?.textContent).toBe('Push day');
    expect(el().querySelector('.last .eyebrow')?.textContent).toContain('Last workout · Gym');
    expect(text()).toContain('Today');
    expect(el().querySelector('.last-items')?.textContent).toContain('4 × 8 · 62.5 kg');
    expect(el().querySelector('.last-items .pr-chip')?.getAttribute('title')).toBe('Heaviest weight 62.5 kg (was 60 kg)');
    expect(el().querySelector('.more-items')).toBeNull();
  });

  it('keeps the home page to what is next, with the rest on the Stats page', async () => {
    await setup({ stats, workouts: [pushDay] });

    expect(el().querySelector('.calendar, .metrics, .chart, app-exercise-progress')).toBeNull();
    expect(el().querySelector('.stats-link')?.getAttribute('href')).toBe('/stats');
  });

  it('shows the first exercises of a long last workout, and links to the rest', async () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ id: `i${i}`, name: `Exercise ${i + 1}`, actual: { sets: 3, reps: 10 }, sets: [] }));
    await setup({ stats, workouts: [pushDay], detail: { ...detail, items, records: [] } });

    expect(el().querySelectorAll('.last-items li').length).toBe(4);
    const more = el().querySelector('.more-items')!;
    expect(more.textContent).toContain('and 3 more');
    expect(more.getAttribute('href')).toBe('/workouts/w1');
  });





  it('fills the weekly ring with the days trained so far', async () => {
    await setup({ stats, workouts: [pushDay] });

    expect(el().querySelector('.ring svg')?.getAttribute('aria-label')).toBe('3 of 7 days with a workout this week');
    expect(el().querySelector('.ring-number')?.textContent?.trim()).toBe('3');
    expect(el().querySelector('.ring-pill')?.textContent?.trim()).toBe('On track');
    const dash = Number(el().querySelector('.ring-value')?.getAttribute('stroke-dasharray')?.split(' ')[0]);
    expect(dash).toBeCloseTo((3 / 7) * 2 * Math.PI * 84, 1);
  });



  it('invites the first workout when nothing is logged', async () => {
    await setup({ stats: { ...stats, totalWorkouts: 0, lastWorkout: null, exercises: [] }, workouts: [] });

    expect(text()).toContain('No workouts logged yet');
    expect(text()).toContain('Log your first workout');
  });

  it('shows the next day of the program you follow', async () => {
    const program: ActiveProgram = {
      programId: 'p1',
      name: 'Shape & Tone',
      startedAt: '',
      completedDays: 3,
      totalDays: 40,
      nextDay: { id: 'd5', position: 3, dayNumber: 5, name: 'Back/Core', done: false, items: [] },
    };
    await setup({ stats, workouts: [pushDay], program });

    expect(el().querySelector('.up-next h2')?.textContent).toContain('Up next: Day 5 · Back/Core');
    expect(el().querySelector('.up-next .eyebrow')?.textContent).toContain('3 of 40 days done');
    expect(el().querySelector('.up-next button')?.textContent).toContain('Start workout');
  });

  it('shows no program card when you follow none', async () => {
    await setup({ stats, workouts: [pushDay] });
    expect(el().querySelector('.up-next')).toBeNull();
  });

  it('shows the ongoing workout first, instead of the next program day', async () => {
    const program: ActiveProgram = {
      programId: 'p1', name: 'Shape & Tone', startedAt: '', completedDays: 3, totalDays: 40,
      nextDay: { id: 'd5', position: 3, dayNumber: 5, name: 'Back/Core', done: false, items: [] },
    };
    await setup({
      stats,
      workouts: [pushDay],
      program,
      ongoing: { id: 'live1', name: 'Shape & Tone · Day 5 · Back/Core', startedAt: '', exerciseCount: 8, exercisesStarted: 2, currentEntry: 1 },
    });

    const banner = el().querySelector('.ongoing')!;
    expect(banner.getAttribute('href')).toBe('/workouts/live1/focus');
    expect(banner.textContent).toContain('2 of 8 exercises started');
    expect(el().querySelector('.up-next')).toBeNull();
  });
});

describe('isNight', () => {
  it('shows the moon from 18:00 to 06:00 and the sun in between', () => {
    expect([0, 5, 18, 23].map(isNight)).toEqual([true, true, true, true]);
    expect([6, 12, 17].map(isNight)).toEqual([false, false, false]);
  });
});
