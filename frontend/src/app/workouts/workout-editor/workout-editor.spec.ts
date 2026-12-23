import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ProgramDayContext } from '../../programs/program.models';
import { RoutineDetail } from '../../routines/routine.models';
import { WorkoutDoneService } from '../workout-done/workout-done.service';
import { WorkoutEditorPage } from './workout-editor';

describe('WorkoutEditorPage', () => {
  let fixture: ComponentFixture<WorkoutEditorPage>;
  let http: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  const el = () => fixture.nativeElement as HTMLElement;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => el().querySelector<T>(selector)!;
  const text = () => el().textContent ?? '';

  const routine: RoutineDetail = {
    id: 'r1',
    name: 'Push day',
    type: 'Gym',
    notes: null,
    items: [
      { id: 'a', name: 'Bench press', target: { sets: 4, reps: 8, weightKg: 60 } },
      { id: 'b', name: 'Push-ups', target: { sets: 3, reps: 15 } },
    ],
    createdAt: '',
    updatedAt: '',
  };

  async function setup(inputs: { routineId?: string; date?: string; programDayId?: string } = {}) {
    TestBed.configureTestingModule({
      imports: [WorkoutEditorPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(WorkoutEditorPage);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne('/api/routines').flush([{ id: 'r1', name: 'Push day', type: 'Gym', itemCount: 2, updatedAt: '' }]);
  }

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function type(selector: string, value: string) {
    const input = $<HTMLInputElement>(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  afterEach(() => http.verify());

  it('starts from a routine: its exercises and planned numbers', async () => {
    await setup({ routineId: 'r1' });
    http.expectOne('/api/routines/r1').flush(routine);
    await settle();

    expect($<HTMLInputElement>('#name').value).toBe('Push day');
    expect(el().querySelectorAll('.item').length).toBe(2);
    expect($<HTMLInputElement>('#item-0-name').value).toBe('Bench press');
    expect($<HTMLInputElement>('#item-0-weightKg').value).toBe('60');
  });

  it('saves what was actually done, linked to the routine, then opens the dashboard on that day', async () => {
    await setup({ routineId: 'r1', date: '2026-01-05' });
    http.expectOne('/api/routines/r1').flush(routine);
    await settle();

    await type('#item-0-weightKg', '62.5');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();

    const req = http.expectOne('/api/workouts');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      date: '2026-01-05',
      routineId: 'r1',
      name: 'Push day',
      type: 'Gym',
      notes: null,
      items: [
        { name: 'Bench press', actual: { sets: 4, reps: 8, weightKg: 62.5 } },
        { name: 'Push-ups', actual: { sets: 3, reps: 15 } },
      ],
      programDayId: null,
    });
    req.flush({ ...req.request.body, id: 'w1', items: [], createdAt: '', updatedAt: '' });
    await settle();

    expect(navigate).toHaveBeenCalledWith(['/stats'], { queryParams: { date: '2026-01-05' } });
    // "Good job!" opens on top.
    expect(TestBed.inject(WorkoutDoneService).current()).toEqual({ id: 'w1', name: 'Push day', records: [] });
  });

  it('ignores a future date in the link', async () => {
    await setup({ date: '2999-01-01' });
    await fixture.whenStable();

    expect($<HTMLInputElement>('#date').value).not.toBe('2999-01-01');
  });

  it('shows the API field errors on the exercise', async () => {
    await setup();
    await fixture.whenStable();
    await type('#name', 'Legs');
    await type('#item-0-name', 'Squat');
    await type('#item-0-sets', '5');
    await type('#item-0-reps', '5');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();

    http
      .expectOne('/api/workouts')
      .flush(
        { errors: { 'items[0].actual.reps': ['Must be between 1 and 500.'] } },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();

    expect(text()).toContain('Please fix the highlighted fields.');
    expect(text()).toContain('Must be between 1 and 500.');
    expect(navigate).not.toHaveBeenCalled();
  });

  const programDay: ProgramDayContext = {
    programId: 'p1',
    programName: 'Shape & Tone',
    totalDays: 40,
    day: {
      id: 'd22',
      position: 15,
      dayNumber: 22,
      name: 'Legs',
      done: false,
      items: [
        { id: 'a', name: 'Leg press (wide stance)', sets: 4, reps: 10, durationMinutes: null, dropset: false, supersetGroup: 1 },
        { id: 'b', name: 'Leg press (narrow stance)', sets: 4, reps: 10, durationMinutes: null, dropset: false, supersetGroup: 1 },
        { id: 'c', name: 'Leg extensions', sets: 3, reps: null, durationMinutes: null, dropset: true, supersetGroup: null },
        { id: 'd', name: 'Cardio', sets: null, reps: null, durationMinutes: 20, dropset: false, supersetGroup: null },
      ],
    },
  };

  it('starts from a program day: the plan card and its exercises', async () => {
    await setup({ programDayId: 'd22' });
    http.expectOne('/api/programs/days/d22').flush(programDay);
    await settle();

    expect($<HTMLInputElement>('#name').value).toBe('Shape & Tone · Day 22 · Legs');
    expect($('.plan .eyebrow').textContent).toContain('day 16 of 40');
    expect($('.plan .superset').textContent).toContain('Superset · 4 sets');
    expect($('.plan').textContent).toContain('Drop set');
    expect($('.plan').textContent).toContain('20 min');
    expect(el().querySelectorAll('app-exercise-list .item').length).toBe(4);
    expect($<HTMLInputElement>('#item-3-durationMinutes').value).toBe('20');
  });

  it('saves the workout as that program day', async () => {
    await setup({ programDayId: 'd22', date: '2026-01-05' });
    http.expectOne('/api/programs/days/d22').flush(programDay);
    await settle();

    await type('#item-2-reps', '12'); // the drop set: reps are what you managed
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();

    const req = http.expectOne('/api/workouts');
    expect(req.request.body.programDayId).toBe('d22');
    expect(req.request.body.items[3]).toEqual({ name: 'Cardio', actual: { durationMinutes: 20 } });
    req.flush({ ...req.request.body, id: 'w1', items: [], createdAt: '', updatedAt: '' });
    await settle();
  });

  it('can log it as an ordinary workout instead', async () => {
    await setup({ programDayId: 'd22' });
    http.expectOne('/api/programs/days/d22').flush(programDay);
    await settle();

    Array.from(el().querySelectorAll<HTMLButtonElement>('.plan button')).find((b) => b.textContent?.includes('Not a program day'))!.click();
    await fixture.whenStable();
    expect(el().querySelector('.plan')).toBeNull();

    await type('#item-2-reps', '12');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();
    const req = http.expectOne('/api/workouts');
    expect(req.request.body.programDayId).toBeNull();
    req.flush({ ...req.request.body, id: 'w1', items: [], createdAt: '', updatedAt: '' });
    await settle();
  });

  it('opens workouts logged set by set in focus mode', async () => {
    TestBed.configureTestingModule({
      imports: [WorkoutEditorPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(WorkoutEditorPage);
    fixture.componentRef.setInput('id', 'w1');
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne('/api/routines').flush([]);
    http.expectOne('/api/workouts/w1').flush({
      id: 'w1', date: '2026-12-17', name: 'Legs', type: 'Gym', routineId: null, notes: null, items: [],
      createdAt: '', updatedAt: '', programDayId: null, perSet: true, inProgress: false, records: [],
    });
    await settle();

    expect(navigate).toHaveBeenCalledWith(['/workouts', 'w1', 'focus'], { replaceUrl: true });
  });
});