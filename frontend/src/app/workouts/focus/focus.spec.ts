import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { FocusEntry, FocusWorkout } from '../workout.models';
import { WorkoutDoneService } from '../workout-done/workout-done.service';
import { FocusPage } from './focus';

describe('FocusPage', () => {
  let fixture: ComponentFixture<FocusPage>;
  let http: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  const el = () => fixture.nativeElement as HTMLElement;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => el().querySelector<T>(selector)!;
  const button = (text: string) =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes(text))!;

  const entry = (id: string, name: string, extra: Partial<FocusEntry> = {}): FocusEntry => ({
    id, name, plan: { sets: 3, reps: 10 }, dropset: false, supersetGroup: null, sets: [], last: null, best: null, ...extra,
  });

  const workout: FocusWorkout = {
    id: 'w1',
    name: 'Shape & Tone · Day 22 · Legs',
    date: '2026-12-17',
    inProgress: true,
    currentEntry: 0,
    notes: null,
    programDayId: 'd22',
    createdAt: '',
    entries: [
      entry('a', 'Squat', {
        last: { date: '2026-11-01', set: { reps: 12, weightKg: 27.5, durationMinutes: null } },
        best: { date: '2026-10-01', set: { reps: 8, weightKg: 40, durationMinutes: null } },
      }),
      entry('b', 'Leg press (wide stance)', { plan: { sets: 2, reps: 10 }, supersetGroup: 1 }),
      entry('c', 'Leg press (narrow stance)', { plan: { sets: 2, reps: 10 }, supersetGroup: 1 }),
      entry('d', 'Cardio', { plan: { durationMinutes: 20 } }),
    ],
  };

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function setup(w: FocusWorkout = workout) {
    TestBed.configureTestingModule({
      imports: [FocusPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(FocusPage);
    fixture.componentRef.setInput('id', 'w1');
    fixture.detectChanges();
    http.expectOne('/api/workouts/w1/focus').flush(w);
    await settle();
  }

  /** The PUT that saves after a change; returns its body. */
  async function expectSave() {
    await new Promise((resolve) => setTimeout(resolve));
    const req = http.expectOne((r) => r.method === 'PUT' && r.url === '/api/workouts/w1/focus');
    req.flush(workout);
    await settle();
    return req.request.body;
  }

  async function typeInto(selector: string, value: string) {
    const input = $<HTMLInputElement>(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  afterEach(() => http.verify());

  it('shows one exercise: history, planned sets, and the next set prefilled', async () => {
    await setup();

    expect($('h1').textContent).toBe('Squat');
    expect($('.eyebrow').textContent).toContain('Exercise 1 of 4');
    expect(el().querySelectorAll('.history-value')[0].textContent).toContain('12 × 27.5 kg');
    expect(el().querySelectorAll('.history-value')[1].textContent).toContain('8 × 40 kg');
    expect($<HTMLInputElement>('#draft-reps').value).toBe('10');
    expect($<HTMLInputElement>('#draft-kg').value).toBe('27.5'); // what you lifted last time
    expect(el().querySelectorAll('.set.planned').length).toBe(2);
    expect(el().querySelectorAll('.segment').length).toBe(4);
  });

  it('logs a set and saves it straight away', async () => {
    await setup();

    await typeInto('#draft-kg', '30');
    button('Log set').click();
    await fixture.whenStable();

    const body = await expectSave();
    expect(body.currentEntry).toBe(0);
    expect(body.entries[0]).toEqual({ id: 'a', sets: [{ reps: 10, weightKg: 30, durationMinutes: null }] });
    expect($('.set.logged').textContent).toContain('10 × 30 kg');
    expect($<HTMLInputElement>('#draft-kg').value).toBe('30');
    expect($('.set.current .set-no').textContent).toBe('2');
  });

  it("refuses a set without reps", async () => {
    await setup();

    await typeInto('#draft-reps', '');
    button('Log set').click();
    await fixture.whenStable();

    expect($('.error').textContent).toContain('Enter reps');
    expect(el().querySelector('.set.logged')).toBeNull();
  });

  it('alternates between the exercises of a superset', async () => {
    await setup({ ...workout, currentEntry: 1 });

    expect($('.tag.superset').textContent).toContain('Superset A1');
    expect($('.hint').textContent).toContain('Leg press (narrow stance)');

    button('Log set').click();
    await fixture.whenStable();
    await expectSave();

    expect($('h1').textContent).toBe('Leg press (narrow stance)');
    expect($('.tag.superset').textContent).toContain('Superset A2');
  });

  it('logs minutes for a timed exercise', async () => {
    await setup({ ...workout, currentEntry: 3 });

    expect($<HTMLInputElement>('#draft-minutes').value).toBe('20');
    button('Done').click();
    await fixture.whenStable();

    const body = await expectSave();
    expect(body.entries[3].sets).toEqual([{ reps: null, weightKg: null, durationMinutes: 20 }]);
  });

  it('moves between exercises and remembers where you are', async () => {
    await setup();

    button('Next').click();
    await fixture.whenStable();
    const body = await expectSave();

    expect(body.currentEntry).toBe(1);
    expect($('h1').textContent).toBe('Leg press (wide stance)');
  });

  it('finishes the workout, leaving out exercises without sets', async () => {
    await setup({
      ...workout,
      currentEntry: 3,
      entries: workout.entries.map((e, i) => (i === 0 ? { ...e, sets: [{ reps: 10, weightKg: 30, durationMinutes: null }] } : e)),
    });

    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
    button('Finish workout').click();
    await settle();

    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ title: 'Finish the workout?', message: '3 exercises have no sets and will be left out.' }));
    const req = http.expectOne('/api/workouts/w1/finish');
    expect(req.request.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    req.flush({ id: 'w1', name: 'Leg day', date: '2026-12-17' });
    await settle();

    expect(navigate).toHaveBeenCalledWith(['/stats'], { queryParams: { date: '2026-12-17' } });
    expect(TestBed.inject(WorkoutDoneService).current()).toEqual({ id: 'w1', name: 'Leg day', records: [] });
  });

  it("won't finish before any set is logged", async () => {
    await setup({ ...workout, currentEntry: 3 });

    button('Finish workout').click();
    await settle();

    expect($('.alert').textContent).toContain('Log at least one set');
  });
});
