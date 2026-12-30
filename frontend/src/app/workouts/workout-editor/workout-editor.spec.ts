import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ExerciseSummary } from '../../exercises/exercise.models';
import { ActiveProgram, ProgramDay, ProgramDayContext } from '../../programs/program.models';
import { RoutineDetail } from '../../routines/routine.models';
import { WorkoutDoneService } from '../workout-done/workout-done.service';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { addDays, localDate } from '../../mood/mood.models';
import { WorkoutSummary } from '../workout.models';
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

  /** What you've logged before: none, unless a test says so. */
  let exercises: Partial<ExerciseSummary>[] = [];
  beforeEach(() => (exercises = []));

  async function setup(
    inputs: { routineId?: string; date?: string; programDayId?: string } = {},
    offers: { recent?: Partial<WorkoutSummary>[]; program?: Partial<ActiveProgram>; days?: Partial<ProgramDay>[] } = {},
  ) {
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
    http.expectOne('/api/programs/active').flush(offers.program ?? null);
    http.expectOne('/api/workouts').flush(offers.recent ?? []);
    if (offers.program) {
      // The days are asked for once the program is known.
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
      http.expectOne('/api/programs/p1').flush({ days: offers.days ?? [] });
    }
  }

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function type(selector: string, value: string) {
    const input = $<HTMLInputElement>(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
  }

  /** The sets of an exercise as typed in the form: "8 × 60". */
  const setsOf = (row: number) =>
    [...el().querySelectorAll('app-exercise-list .item')[row].querySelectorAll('li.set-row')].map((li) =>
      [...li.querySelectorAll('input')].map((i) => i.value).join(' × '),
    );

  afterEach(() => http.verify());

  it('starts from a routine: its exercises and planned numbers', async () => {
    await setup({ routineId: 'r1' });
    http.expectOne('/api/routines/r1').flush(routine);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();

    expect($('.filled').textContent).toBe('Push day');
    expect(el().querySelector('.choice')).toBeNull(); // folded away
    expect(el().querySelectorAll('.item').length).toBe(2);
    expect($<HTMLInputElement>('#item-0-name').value).toBe('Bench press');
    expect(setsOf(0)).toEqual(['8 × 60', '8 × 60', '8 × 60', '8 × 60']);
    expect(setsOf(1)).toEqual(['15 × ', '15 × ', '15 × ']);
  });

  it('saves what was actually done, linked to the routine, then opens the dashboard on that day', async () => {
    await setup({ routineId: 'r1', date: '2026-01-05' });
    http.expectOne('/api/routines/r1').flush(routine);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();

    for (const set of [0, 1, 2, 3]) await type(`#item-0-set-${set}-weightKg`, '62,5');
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
    await type('#item-0-set-0-reps', '5');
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
    http.expectOne('/api/exercises').flush(exercises);
    await settle();

    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes('Change name'))!.click();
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
    http.expectOne('/api/exercises').flush(exercises);
    await settle();

    // The drop set: reps are what you managed.
    for (const [set, reps] of ['12', '10', '7'].entries()) await type(`#item-2-set-${set}-reps`, reps);
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();

    const req = http.expectOne('/api/workouts');
    expect(req.request.body.programDayId).toBe('d22');
    const set = (reps: number) => ({ reps, weightKg: null, durationMinutes: null });
    expect(req.request.body.items[2]).toEqual({ name: 'Leg extensions', actual: {}, sets: [set(12), set(10), set(7)] });
    expect(req.request.body.items[3]).toEqual({ name: 'Cardio', actual: { durationMinutes: 20 } });
    req.flush({ ...req.request.body, id: 'w1', items: [], createdAt: '', updatedAt: '' });
    await settle();
  });

  it('can log it as an ordinary workout instead', async () => {
    await setup({ programDayId: 'd22' });
    http.expectOne('/api/programs/days/d22').flush(programDay);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();

    Array.from(el().querySelectorAll<HTMLButtonElement>('.plan button')).find((b) => b.textContent?.includes('Not a program day'))!.click();
    await fixture.whenStable();
    expect(el().querySelector('.plan')).toBeNull();

    for (const set of [0, 1, 2]) await type(`#item-2-set-${set}-reps`, '12');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();
    const req = http.expectOne('/api/workouts');
    expect(req.request.body.programDayId).toBeNull();
    req.flush({ ...req.request.body, id: 'w1', items: [], createdAt: '', updatedAt: '' });
    await settle();
  });

  const chip = (label: string) =>
    [...el().querySelectorAll<HTMLButtonElement>('.chip')].find((c) => c.textContent?.includes(label))!;

  it('sets the day with Today and Yesterday', async () => {
    await setup();
    await settle();
    expect(chip('Today').getAttribute('aria-pressed')).toBe('true');

    chip('Yesterday').click();
    await settle();
    expect($<HTMLInputElement>('#date').value).toBe(addDays(localDate(), -1));
    expect(chip('Today').getAttribute('aria-pressed')).toBe('false');
    expect(chip('Yesterday').getAttribute('aria-pressed')).toBe('true');
  });

  it('repeats a recent workout with the numbers you did then', async () => {
    const date = localDate();
    await setup({}, {
      program: { programId: 'p1', name: 'Shape & Tone', nextDay: programDay.day },
      recent: [
        { id: 'w5', name: 'Shape & Tone · Day 21 · Arms', date },
        { id: 'w4', name: 'Evening run', date },
        { id: 'w3', name: 'evening run', date },
      ],
    });
    await settle();
    expect(chip('Day 22 · Legs')).toBeTruthy();
    expect(chip('Day 21')).toBeUndefined(); // program workouts aren't repeated
    expect([...el().querySelectorAll('.chip')].filter((c) => /evening run/i.test(c.textContent!)).length).toBe(1);

    chip('Evening run').click();
    http.expectOne('/api/workouts/w4').flush({
      id: 'w4', name: 'Evening run', type: 'Running', routineId: null, notes: 'Rainy',
      items: [{ id: 'x', name: 'Easy run', actual: { distanceKm: 5, durationMinutes: 30 } }],
    });
    await settle();
    expect(el().querySelector('#name')).toBeNull(); // already known
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();

    const req = http.expectOne('/api/workouts');
    expect(req.request.body).toEqual({
      date, routineId: null, name: 'Evening run', type: 'Running', notes: null, programDayId: null,
      items: [{ name: 'Easy run', actual: { distanceKm: 5, durationMinutes: 30 } }],
    });
    req.flush({ ...req.request.body, id: 'w9' });
    await settle();
  });

  it('asks before replacing numbers you typed, and drops the program day when you switch', async () => {
    await setup({ programDayId: 'd22' });
    http.expectOne('/api/programs/days/d22').flush(programDay);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();
    await type('#item-0-set-0-weightKg', '80');
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    $('#pick-other').click();
    await settle();

    chip('Push day').click();
    await settle();
    expect($<HTMLInputElement>('#item-0-set-0-weightKg').value).toBe('80');

    chip('Push day').click();
    await settle();
    http.expectOne('/api/routines/r1').flush(routine);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
    expect($<HTMLInputElement>('#item-0-name').value).toBe('Bench press');
    expect(el().querySelector('.plan')).toBeNull();
    expect($('.filled').textContent).toBe('Push day');
  });

  const click = async (label: string) => {
    [...el().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label))!.click();
    await settle();
  };

  it('can pick the program day again after "Not a program day"', async () => {
    await setup({}, { program: { programId: 'p1', name: 'Shape & Tone', nextDay: programDay.day } });
    await settle();
    for (let i = 0; i < 2; i++) {
      chip('Day 22 · Legs').click();
      http.expectOne('/api/programs/days/d22').flush(programDay);
      http.expectOne('/api/exercises').flush([]);
      await settle();
      expect(el().querySelector('.plan')).toBeTruthy();
      if (i === 0) await click('Not a program day');
    }

    for (const set of [0, 1, 2]) await type(`#item-2-set-${set}-reps`, '12');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();
    const req = http.expectOne('/api/workouts');
    expect(req.request.body.programDayId).toBe('d22');
    req.flush({ ...req.request.body, id: 'w1' });
    await settle();
  });

  it('shows one empty exercise when you go back to "Something else"', async () => {
    await setup({ routineId: 'r1' });
    http.expectOne('/api/routines/r1').flush(routine);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();
    await click('Pick something else');
    chip('Something else').click();
    await settle();

    expect(el().querySelectorAll('.item').length).toBe(1);
    expect($<HTMLInputElement>('#item-0-name').value).toBe('');
  });

  it('keeps the form when you tap "Something else" while it is already picked', async () => {
    await setup();
    await settle();
    await type('#name', 'Morning session');
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask');
    chip('Something else').click();
    await settle();

    expect(ask).not.toHaveBeenCalled();
    expect($<HTMLInputElement>('#name').value).toBe('Morning session');
  });

  it('asks before replacing a name you typed', async () => {
    await setup();
    await settle();
    await type('#name', 'Leg day with Sam');
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(false);
    chip('Push day').click();
    await settle();

    expect(ask).toHaveBeenCalledOnce();
    expect($<HTMLInputElement>('#name').value).toBe('Leg day with Sam');
  });

  it.each(['Remove exercise 1', 'Move exercise 1 down'])('asks before undoing "%s"', async (label) => {
    await setup({ routineId: 'r1' }, { recent: [{ id: 'w4', name: 'Evening run', date: localDate() }] });
    http.expectOne('/api/routines/r1').flush(routine);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();
    $(`[aria-label="${label}"]`).click();
    await settle();
    await click('Pick something else');
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(false);
    chip('Evening run').click();
    await settle();

    expect(ask).toHaveBeenCalledOnce();
    expect($<HTMLInputElement>('#item-0-name').value).toBe('Push-ups');
  });

  it('repeats a focus mode workout set by set', async () => {
    await setup({}, { recent: [{ id: 'w4', name: 'Legs', date: localDate() }] });
    await settle();
    chip('Legs').click();
    const set = (reps: number, weightKg: number) => ({ reps, weightKg, durationMinutes: null });
    http.expectOne('/api/workouts/w4').flush({
      id: 'w4', name: 'Legs', type: 'Gym', routineId: null, perSet: true,
      items: [
        { id: 'a', name: 'Squat', actual: { sets: 3, reps: 10, weightKg: 80 }, sets: [set(10, 40), set(10, 60), set(10, 80)] },
        { id: 'b', name: 'Leg curl', actual: { sets: 2, reps: 12, weightKg: 30 }, sets: [set(12, 30), set(12, 30)] },
        { id: 'c', name: 'Cardio', actual: { sets: null, reps: null, durationMinutes: 20 }, sets: [{ reps: null, weightKg: null, durationMinutes: 20 }] },
      ],
    });
    await settle();

    expect([0, 1, 2].map(setsOf)).toEqual([['10 × 40', '10 × 60', '10 × 80'], ['12 × 30', '12 × 30'], []]);
    expect($<HTMLInputElement>('#item-2-durationMinutes').value).toBe('20');
  });

  it('logs different reps per set: a new set starts like the last one', async () => {
    await setup();
    await settle();
    await type('#item-0-name', 'Squat');
    await type('#item-0-set-0-reps', '10');
    await type('#item-0-set-0-weightKg', '42,5');
    await click('+ Add set');
    await click('+ Add set');
    await click('+ Add set');
    expect(setsOf(0)).toEqual(['10 × 42.5', '10 × 42.5', '10 × 42.5', '10 × 42.5']);
    $('[aria-label="Remove set 4 of exercise 1"]').click();
    await settle();
    await type('#item-0-set-1-reps', '8');
    await type('#item-0-set-2-reps', '');

    $<HTMLButtonElement>('button[type=submit]').click();
    await settle();
    expect($('.sets').textContent).toContain('Required');
    http.expectNone('/api/workouts');

    await type('#item-0-set-2-reps', '6');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();
    const req = http.expectOne('/api/workouts');
    const set = (reps: number) => ({ reps, weightKg: 42.5, durationMinutes: null });
    expect(req.request.body.items).toEqual([{ name: 'Squat', actual: {}, sets: [set(10), set(8), set(6)] }]);
    req.flush({ ...req.request.body, id: 'w1' });
    await settle();
  });

  it('logs cardio with only a duration, and a run with a comma', async () => {
    await setup();
    await settle();
    await type('#item-0-name', 'Bike');
    await type('#item-0-durationMinutes', '12,5');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();
    let req = http.expectOne('/api/workouts');
    expect(req.request.body.items).toEqual([{ name: 'Bike', actual: { durationMinutes: 12.5 } }]);
    req.flush(null, { status: 500, statusText: 'Broken' });
    await settle();

    $<HTMLInputElement>('input[type=radio][value=Running], .type-option:nth-child(3) input').click();
    await settle();
    expect(el().querySelector('.sets')).toBeNull();
    await type('#item-0-distanceKm', 'far');
    $<HTMLButtonElement>('button[type=submit]').click();
    await settle();
    expect(text()).toContain('Enter a number');

    await type('#item-0-distanceKm', '21,22');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();
    req = http.expectOne('/api/workouts');
    expect(req.request.body.items).toEqual([{ name: 'Bike', actual: { distanceKm: 21.22, durationMinutes: 12.5 } }]);
    req.flush({ ...req.request.body, id: 'w1' });
    await settle();
  });

  it('suggests the weights from last time for a program day', async () => {
    exercises = [
      { name: 'leg extensions ', lastWeightKg: 42.5 }, // written differently
      { name: 'Cardio', lastWeightKg: null },
    ];
    await setup({ programDayId: 'd22' });
    http.expectOne('/api/programs/days/d22').flush(programDay);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();

    expect([0, 2, 3].map(setsOf)).toEqual([Array(4).fill('10 × '), Array(3).fill(' × 42.5'), []]);
    expect(text()).toContain('Weights are from last time.');
  });

  it("puts last time's weight before a routine's planned one, and works without your history", async () => {
    exercises = [{ name: 'Bench press', lastWeightKg: 65 }];
    await setup({ routineId: 'r1' });
    http.expectOne('/api/routines/r1').flush(routine);
    http.expectOne('/api/exercises').flush(exercises);
    await settle();
    expect($<HTMLInputElement>('#item-0-set-0-weightKg').value).toBe('65');
    expect($<HTMLInputElement>('#item-1-set-0-weightKg').value).toBe('');

    http.verify();
    TestBed.resetTestingModule();
    await setup({ routineId: 'r1' });
    http.expectOne('/api/routines/r1').flush(routine);
    http.expectOne('/api/exercises').flush(null, { status: 500, statusText: 'Broken' });
    await settle();
    expect($<HTMLInputElement>('#item-0-set-0-weightKg').value).toBe('60'); // the plan
    expect(text()).not.toContain('Weights are from last time.');
  });

  it('logs another day of the program, and goes back to "Another day" when you keep what you typed', async () => {
    const next = { ...programDay.day, id: 'd21', dayNumber: 21, name: 'Arms' };
    await setup({}, {
      program: { programId: 'p1', name: 'Shape & Tone', nextDay: next },
      days: [{ ...next, id: 'd20', dayNumber: 20, done: true }, next, programDay.day],
    });
    await settle();
    const choose = async () => {
      const select = $<HTMLSelectElement>('.other-day');
      expect([...select.options].map((o) => o.textContent)).toEqual(['Another day…', 'Day 22 · Legs']);
      select.value = 'd22';
      select.dispatchEvent(new Event('change'));
      await settle();
    };

    await type('#item-0-name', 'Squat');
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await choose();
    expect($<HTMLSelectElement>('.other-day').value).toBe('');
    expect($<HTMLInputElement>('#item-0-name').value).toBe('Squat');

    await choose();
    expect(ask).toHaveBeenCalledTimes(2);
    http.expectOne('/api/programs/days/d22').flush(programDay);
    http.expectOne('/api/exercises').flush([]);
    await settle();
    expect($('.filled').textContent).toBe('Shape & Tone · Day 22 · Legs');
    expect($('#plan-title').textContent).toBe('Day 22 · Legs');
  });

  it('keeps the form when a choice fails to load', async () => {
    await setup();
    await settle();
    chip('Push day').click();
    http.expectOne('/api/routines/r1').flush(null, { status: 500, statusText: 'Broken' });
    http.expectOne('/api/exercises').flush([]);
    await settle();

    expect(text()).toContain("Couldn't load that routine.");
    expect(chip('Something else').getAttribute('aria-pressed')).toBe('true');
    expect(el().querySelectorAll('.item').length).toBe(1);
  });

  it('names the workout after its type when you leave the name empty', async () => {
    await setup();
    await settle();
    await type('#item-0-name', 'Squat');
    await type('#item-0-set-0-reps', '5');
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();

    const req = http.expectOne('/api/workouts');
    expect(req.request.body.name).toBe('Gym workout');
    req.flush({ ...req.request.body, id: 'w1' });
    await settle();
  });

  it('opens workouts logged in focus mode there', async () => {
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
    http.expectOne('/api/workouts/w1').flush({
      id: 'w1', date: '2026-12-17', name: 'Legs', type: 'Gym', routineId: null, notes: null, items: [],
      createdAt: '', updatedAt: '', programDayId: null, perSet: true, inProgress: false, records: [],
    });
    await settle();

    expect(navigate).toHaveBeenCalledWith(['/workouts', 'w1', 'focus'], { replaceUrl: true });
  });
});