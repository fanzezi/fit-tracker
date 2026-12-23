import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { RoutineDetail } from '../routine.models';
import { RoutineEditorPage } from './routine-editor';

describe('RoutineEditorPage', () => {
  let fixture: ComponentFixture<RoutineEditorPage>;
  let http: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  const el = () => fixture.nativeElement as HTMLElement;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => el().querySelector<T>(selector)!;
  const text = () => el().textContent ?? '';

  async function setup(id?: string) {
    TestBed.configureTestingModule({
      imports: [RoutineEditorPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    fixture = TestBed.createComponent(RoutineEditorPage);
    if (id) fixture.componentRef.setInput('id', id);
    fixture.detectChanges();
    if (!id) await fixture.whenStable(); // with an id, a request is pending until the test answers it
  }

  /** Let awaited promises in the component resume after a flushed response, then re-render. */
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

  async function chooseType(label: string) {
    const option = Array.from(el().querySelectorAll<HTMLLabelElement>('.type-option')).find((o) =>
      o.textContent?.includes(label),
    )!;
    option.querySelector('input')!.click();
    await fixture.whenStable();
  }

  async function submit() {
    $<HTMLButtonElement>('button[type=submit]').click();
    await fixture.whenStable();
  }

  afterEach(() => http.verify());

  it('starts with one empty gym exercise', async () => {
    await setup();

    expect(text()).toContain('New routine');
    expect(el().querySelectorAll('.item').length).toBe(1);
    expect($('#item-0-sets')).toBeTruthy();
    expect($('#item-0-reps')).toBeTruthy();
    expect($('#item-0-durationMinutes')).toBeTruthy(); // optional: timed cardio
    expect(el().querySelector('#item-0-distanceKm')).toBeNull();
  });

  it('shows errors and sends nothing when required fields are empty', async () => {
    await setup();

    await submit();

    expect(text()).toContain('Give your routine a name.');
    expect(text()).toContain('Name this exercise.');
    expect(text()).toContain('Required'); // sets and reps for gym
    http.expectNone('/api/routines');
  });

  it('only sends the fields that belong to the chosen type', async () => {
    await setup();
    await type('#name', 'Morning flow');
    await type('#item-0-name', 'Sun salutation');
    await type('#item-0-sets', '3'); // typed while still "Gym"…
    await chooseType('Yoga'); // …then switched to yoga
    await type('#item-0-durationMinutes', '5');

    await submit();

    const req = http.expectOne({ method: 'POST', url: '/api/routines' });
    expect(req.request.body).toEqual({
      name: 'Morning flow',
      type: 'Yoga',
      notes: null,
      items: [{ name: 'Sun salutation', target: { durationMinutes: 5 } }],
    });
    req.flush({});
    await settle();
    expect(navigate).toHaveBeenCalledWith('/routines');
  });

  it('running needs a distance or a duration', async () => {
    await setup();
    await chooseType('Running');
    await type('#name', '5k');
    await type('#item-0-name', 'Easy run');

    await submit();

    expect(text()).toContain('Set a distance, a duration, or both.');
    http.expectNone('/api/routines');
  });

  it('adds, reorders and removes exercises', async () => {
    await setup();
    await type('#item-0-name', 'Squat');
    $<HTMLButtonElement>('.btn.add').click();
    await fixture.whenStable();
    await type('#item-1-name', 'Deadlift');

    $<HTMLButtonElement>('[aria-label="Move exercise 2 up"]').click();
    await fixture.whenStable();
    expect($<HTMLInputElement>('#item-0-name').value).toBe('Deadlift');
    expect($<HTMLInputElement>('#item-1-name').value).toBe('Squat');

    $<HTMLButtonElement>('[aria-label="Remove exercise 1"]').click();
    await fixture.whenStable();
    expect(el().querySelectorAll('.item').length).toBe(1);
    expect($<HTMLInputElement>('#item-0-name').value).toBe('Squat');
  });

  it('loads an existing routine and saves it with PUT', async () => {
    await setup('r1');
    const existing: RoutineDetail = {
      id: 'r1',
      name: 'Push day',
      type: 'Gym',
      notes: 'Heavy',
      items: [{ id: 'i1', name: 'Bench press', target: { sets: 4, reps: 8, weightKg: 60 } }],
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    };
    http.expectOne('/api/routines/r1').flush(existing);
    await settle();

    expect(text()).toContain('Edit routine');
    expect($<HTMLInputElement>('#name').value).toBe('Push day');
    expect($<HTMLInputElement>('#item-0-weightKg').value).toBe('60');

    await type('#item-0-reps', '10');
    await submit();

    const req = http.expectOne({ method: 'PUT', url: '/api/routines/r1' });
    expect(req.request.body.items[0].target).toEqual({ sets: 4, reps: 10, weightKg: 60 });
    req.flush(existing);
  });

  it('shows the API validation errors next to the right field', async () => {
    await setup();
    await type('#name', 'Legs');
    await type('#item-0-name', 'Squat');
    await type('#item-0-sets', '3');
    await type('#item-0-reps', '5');

    await submit();
    http
      .expectOne('/api/routines')
      .flush(
        { errors: { 'items[0].target.reps': ['Must be between 1 and 500.'] } },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();

    expect(text()).toContain('Please fix the highlighted fields.');
    expect($('#item-0-reps').parentElement!.textContent).toContain('Must be between 1 and 500.');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows a message when the routine does not exist', async () => {
    await setup('missing');
    http.expectOne('/api/routines/missing').flush(null, { status: 404, statusText: 'Not Found' });
    await settle();

    expect(text()).toContain("This routine doesn't exist, or it isn't yours.");
  });
});
