import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ActiveProgram, ProgramSummary, describeItem, toBlocks } from '../program.models';
import { ProgramListPage } from './program-list';

describe('ProgramListPage', () => {
  let fixture: ComponentFixture<ProgramListPage>;
  let http: HttpTestingController;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';

  const builtIn: ProgramSummary = { id: 'p1', name: 'Shape & Tone', builtIn: true, dayCount: 40, exerciseCount: 260, isActive: false };
  const mine: ProgramSummary = { id: 'p2', name: 'My plan', builtIn: false, dayCount: 2, exerciseCount: 4, isActive: false };

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function setup(programs: ProgramSummary[], active: ActiveProgram | null) {
    TestBed.configureTestingModule({
      imports: [ProgramListPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProgramListPage);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne('/api/programs').flush(programs);
    http.expectOne('/api/programs/active').flush(active);
    await settle();
  }

  afterEach(() => http.verify());

  it('lists built-in and imported programs; only imports can be deleted', async () => {
    await setup([builtIn, mine], null);

    expect(text()).toContain('Follow a program');
    const rows = el().querySelectorAll('.program');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Built-in');
    expect(rows[0].querySelector('[aria-label="Delete Shape & Tone"]')).toBeNull();
    expect(rows[1].querySelector('[aria-label="Delete My plan"]')).not.toBeNull();
  });

  it('shows progress and the next day, and starts it in focus mode', async () => {
    await setup([{ ...builtIn, isActive: true }], {
      programId: 'p1',
      name: 'Shape & Tone',
      startedAt: '',
      completedDays: 10,
      totalDays: 40,
      nextDay: {
        id: 'd12', position: 10, dayNumber: 15, name: 'Legs', done: false,
        items: [{ id: 'i', name: 'Squat', sets: 4, reps: 10, durationMinutes: null, dropset: false, supersetGroup: null }],
      },
    });

    expect(text()).toContain("You're following");
    expect(text()).toContain('10 of 40 days done');
    expect(el().querySelector('.progress-fill')?.getAttribute('style')).toContain('width: 25%');
    expect(el().querySelector('.next h3')?.textContent).toBe('Day 15 · Legs');
    expect(text()).toContain('✓ Following');

    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(el().querySelector('.next a')?.getAttribute('href')).toBe('/workouts/new?programDayId=d12');

    Array.from(el().querySelectorAll<HTMLButtonElement>('.next button')).find((b) => b.textContent?.includes('Start workout'))!.click();
    const req = http.expectOne('/api/workouts/live');
    expect(req.request.body.programDayId).toBe('d12');
    req.flush({ id: 'live1' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(navigate).toHaveBeenCalledWith(['/workouts', 'live1', 'focus']);
  });

  it('starts a program', async () => {
    await setup([builtIn], null);

    el().querySelector<HTMLButtonElement>('[aria-label="Start Shape & Tone"]')!.click();
    const req = http.expectOne('/api/programs/p1/start');
    expect(req.request.method).toBe('POST');
    req.flush({ programId: 'p1', name: 'Shape & Tone', startedAt: '', completedDays: 0, totalDays: 40, nextDay: null });
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();

    // Reloads both lists.
    http.expectOne('/api/programs').flush([{ ...builtIn, isActive: true }]);
    http.expectOne('/api/programs/active').flush(null);
    await settle();
    expect(el().querySelector('.notice')?.textContent).toContain("You're following Shape & Tone");
  });

  it('shows why an imported file was refused', async () => {
    await setup([builtIn], null);

    const input = el().querySelector<HTMLInputElement>('input[type=file]')!;
    const file = new File(['Day 1 - Legs,,\nSquat,4 set,10per'], 'bad.csv', { type: 'text/csv' });
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve));

    const req = http.expectOne('/api/programs/import');
    expect(req.request.body).toEqual({ fileName: 'bad.csv', content: 'Day 1 - Legs,,\nSquat,4 set,10per' });
    req.flush(
      { errors: { content: ['Line 2: couldn\'t read the reps "10per".'] } },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();

    expect(el().querySelector('.alert')?.textContent).toContain('Line 2: couldn\'t read the reps "10per".');
  });
});

describe('program models', () => {
  const item = (id: string, group: number | null, extra = {}) => ({
    id, name: id, sets: 4, reps: 10, durationMinutes: null, dropset: false, supersetGroup: group, ...extra,
  });

  it('groups consecutive superset items into one block', () => {
    const blocks = toBlocks([item('a', null), item('b', 1), item('c', 1), item('d', 2), item('e', 2), item('f', null)]);
    expect(blocks.map((b) => b.items.map((i) => i.id).join(''))).toEqual(['a', 'bc', 'de', 'f']);
    expect(blocks.map((b) => b.superset)).toEqual([false, true, true, false]);
  });

  it('describes sets, reps, drop sets and minutes', () => {
    expect(describeItem(item('a', null))).toBe('4 × 10');
    expect(describeItem(item('a', null, { reps: null, dropset: true }))).toBe('4 sets');
    expect(describeItem(item('a', null, { sets: null, reps: null, durationMinutes: 20 }))).toBe('20 min');
    expect(describeItem(item('a', 1), true)).toBe('10 reps');
  });
});
