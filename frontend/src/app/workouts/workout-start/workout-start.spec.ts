import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ActiveProgram, ProgramDay } from '../../programs/program.models';
import { RoutineSummary, RoutineType } from '../../routines/routine.models';
import { FocusService } from '../focus.service';
import { OngoingWorkout } from '../workout.models';
import { WorkoutStartPage } from './workout-start';

describe('WorkoutStartPage', () => {
  let fixture: ComponentFixture<WorkoutStartPage>;
  let http: HttpTestingController;
  const startAndOpen = vi.fn();
  const el = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(text));
  const link = (text: string) => [...el().querySelectorAll('a')].find((a) => a.textContent?.includes(text));

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function render(data: {
    ongoing?: OngoingWorkout;
    program?: ActiveProgram;
    days?: ProgramDay[];
    routines?: RoutineSummary[];
    fail?: boolean;
    garmin?: boolean;
  }) {
    startAndOpen.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      imports: [WorkoutStartPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FocusService, useValue: { startAndOpen } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(WorkoutStartPage);
    fixture.detectChanges();
    TestBed.tick();
    const answer = (url: string, body: object | null) => {
      const request = http.expectOne(url);
      if (data.fail) request.flush(null, { status: 500, statusText: 'Broken' });
      else request.flush(body);
    };
    answer('/api/workouts/live', data.ongoing ?? null);
    answer('/api/programs/active', data.program ?? null);
    answer('/api/routines', data.routines ?? []);
    answer('/api/garmin', { enabled: data.garmin ?? false });
    if (data.program?.nextDay && !data.fail) {
      // The days are asked for once the program is known.
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
      http.expectOne('/api/programs/p').flush({ days: data.days ?? [data.program.nextDay] });
    }
    await settle();
  }

  const routine = (id: string, type: RoutineType = 'Gym', itemCount = 3): RoutineSummary => ({
    id,
    name: `Routine ${id}`,
    type,
    itemCount,
    updatedAt: '2026-12-17T10:00:00Z',
  });

  const program: ActiveProgram = {
    programId: 'p',
    name: 'Shape & Tone',
    startedAt: '2026-12-01T10:00:00Z',
    completedDays: 11,
    totalDays: 48,
    nextDay: { id: 'd12', position: 11, dayNumber: 12, name: 'Legs', items: [], done: false },
  };

  const ongoing: OngoingWorkout = {
    id: 'w1',
    name: 'Push day',
    startedAt: '2026-12-29T10:00:00Z',
    exerciseCount: 5,
    exercisesStarted: 2,
    currentEntry: 1,
  };

  it('offers the next program day, to start or to log afterwards', async () => {
    await render({ program });

    expect(el().querySelector('#next-title')?.textContent).toBe('Day 12 · Legs');
    expect(link('Log afterwards')?.getAttribute('href')).toBe('/workouts/new?programDayId=d12');
    button('Start workout')!.click();
    expect(startAndOpen).toHaveBeenCalledWith({ programDayId: 'd12' });
  });

  it('lets you do another day, and says the next one stays in line', async () => {
    const day = (dayNumber: number, name: string, done = false) => ({ ...program.nextDay!, id: `d${dayNumber}`, dayNumber, name, done });
    await render({ program, days: [day(11, 'Back', true), day(12, 'Legs'), day(13, 'Arms')] });

    const select = el().querySelector<HTMLSelectElement>('#swap-day')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual(['Day 12 · Legs (next)', 'Day 13 · Arms']);
    select.value = 'd13';
    select.dispatchEvent(new Event('change'));
    await settle();

    expect(el().querySelector('#next-title')?.textContent).toBe('Day 13 · Arms');
    expect(el().textContent).toContain('Day 12 · Legs stays next in line.');
    expect(link('Log afterwards')?.getAttribute('href')).toBe('/workouts/new?programDayId=d13');
    button('Start workout')!.click();
    expect(startAndOpen).toHaveBeenCalledWith({ programDayId: 'd13' });
  });

  it('puts the workout in progress first and offers no other start', async () => {
    await render({ ongoing, program, routines: [routine('a')] });

    expect(link('Continue')?.getAttribute('href')).toBe('/workouts/w1/focus');
    expect(el().querySelector('#next-title')).toBeNull();
    expect(button('Start')).toBeUndefined();
    expect(link('Log')?.getAttribute('href')).toBe('/workouts/new?routineId=a');
  });

  it('starts gym routines, and only logs the others', async () => {
    await render({ routines: [routine('run', 'Running'), routine('empty', 'Gym', 0), routine('gym')] });

    const rows = [...el().querySelectorAll('.row')];
    expect(rows.map((r) => !!r.querySelector('button'))).toEqual([false, false, true]);
    rows[2].querySelector('button')!.click();
    expect(startAndOpen).toHaveBeenCalledWith({ routineId: 'gym' });
  });

  it('shows five routines until you ask for all', async () => {
    await render({ routines: ['1', '2', '3', '4', '5', '6', '7'].map((id) => routine(id)) });
    expect(el().querySelectorAll('.row').length).toBe(5);

    button('Show all 7 routines')!.click();
    await settle();
    expect(el().querySelectorAll('.row').length).toBe(7);
  });

  it('points to programs when you follow none, or finished yours', async () => {
    await render({});
    expect(link('Follow a program')?.getAttribute('href')).toBe('/programs');
    expect(link('Create a routine')).toBeTruthy();

    TestBed.resetTestingModule();
    await render({ program: { ...program, completedDays: 48, nextDay: null } });
    expect(el().textContent).toContain('Program complete');
    expect(button('Start workout')).toBeUndefined();
  });

  it('offers the Garmin import only where it is set up', async () => {
    await render({ garmin: true });
    expect(link('Import from Garmin')?.getAttribute('href')).toBe('/garmin');

    TestBed.resetTestingModule();
    await render({});
    expect(link('Import from Garmin')).toBeUndefined();
  });

  it('can still log a past workout when nothing loads', async () => {
    await render({ fail: true });

    expect(el().querySelectorAll('.alert').length).toBe(2);
    expect(link('Log a past workout')?.getAttribute('href')).toBe('/workouts/new');
  });
});
