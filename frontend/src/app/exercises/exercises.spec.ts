import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { localDate } from '../mood/mood.models';
import { ExerciseHistoryPage } from './exercise-history/exercise-history';
import { ExerciseListPage } from './exercise-list/exercise-list';
import { ExerciseHistory, ExerciseSummary, describePart } from './exercise.models';

@Component({ template: '' })
class Blank {}

const today = localDate();

describe('describePart', () => {
  it('describes one line or each set', () => {
    expect(describePart({ actual: { sets: 4, reps: 8, weightKg: 60 }, sets: [] })).toBe('4 × 8 · 60 kg');
    expect(
      describePart({
        actual: {},
        sets: [
          { reps: 10, weightKg: 60, durationMinutes: null },
          { reps: 8, weightKg: 62.5, durationMinutes: null },
        ],
      }),
    ).toBe('10 × 60 kg, 8 × 62.5 kg');
  });
});

describe('ExerciseListPage', () => {
  const list: ExerciseSummary[] = [
    { name: 'Bench press', type: 'Gym', timesLogged: 6, firstDate: '2026-11-01', lastDate: today, lastWeightKg: null },
    { name: 'Chest/Delts fly', type: 'Gym', timesLogged: 1, firstDate: today, lastDate: today, lastWeightKg: null },
    { name: 'Run', type: 'Running', timesLogged: 2, firstDate: '2026-12-01', lastDate: today, lastWeightKg: null },
  ];

  async function render() {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ExerciseListPage);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne('/api/exercises').flush(list);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('links every exercise to its history, even names with a slash', async () => {
    const { el } = await render();
    const links = [...el.querySelectorAll<HTMLAnchorElement>('.list a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/exercises/Bench%20press',
      '/exercises/Chest%2FDelts%20fly',
      '/exercises/Run',
    ]);
    expect(links[0].textContent).toContain('6 times · last time today');
    expect(links[1].textContent).toContain('Once');
  });

  it('finds an exercise by name', async () => {
    const { el, fixture } = await render();
    const input = el.querySelector<HTMLInputElement>('input[type=search]')!;
    input.value = 'run';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(el.querySelectorAll('.list a').length).toBe(1);
    expect(el.textContent).toContain('1 of 3');
  });
});

describe('ExerciseHistoryPage', () => {
  const history: ExerciseHistory = {
    name: 'Chest/Delts fly',
    records: [{ kind: 'HeaviestWeight', value: 65, date: today, workoutId: 'w2', workoutName: 'Push day', previous: 60 }],
    sessions: [
      {
        workoutId: 'w2', workoutName: 'Push day', date: today, type: 'Gym',
        parts: [{ actual: { sets: 3, reps: 8, weightKg: 65 }, sets: [] }],
        values: { HeaviestWeight: 65, MostVolume: 1560 }, newRecords: ['HeaviestWeight'],
      },
      {
        workoutId: 'w1', workoutName: 'Upper body', date: '2026-11-01', type: 'Gym',
        parts: [{ actual: { sets: 3, reps: 10, weightKg: 60 }, sets: [] }],
        values: { HeaviestWeight: 60, MostVolume: 1800 }, newRecords: [],
      },
    ],
  };

  async function open(answer: ExerciseHistory | null) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'exercises/:name', component: ExerciseHistoryPage }, { path: '**', component: Blank }], withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create();
    // The name comes from the address, slash and all.
    const url = TestBed.inject(Router).serializeUrl(TestBed.inject(Router).createUrlTree(['/exercises', 'Chest/Delts fly']));
    const pending = harness.navigateByUrl(url);
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
    const req = http.expectOne('/api/exercises/history?name=Chest%2FDelts%20fly');
    if (answer) req.flush(answer);
    else req.flush(null, { status: 404, statusText: 'Not Found' });
    await pending;
    await harness.fixture.whenStable();
    return { harness, el: harness.routeNativeElement as HTMLElement };
  }

  it('shows the records, a chart and every workout, newest first', async () => {
    const { el } = await open(history);

    expect(el.querySelector('h1')?.textContent).toBe('Chest/Delts fly');
    expect(el.querySelector('.records')?.textContent).toContain('65 kg');
    expect([...el.querySelectorAll('.kinds button')].map((b) => b.textContent)).toEqual(['Heaviest set', 'Volume']);
    expect(el.querySelectorAll('app-progress-chart circle.dot').length).toBe(2);
    expect(el.querySelectorAll('app-progress-chart circle.dot.record').length).toBe(1);

    const rows = [...el.querySelectorAll('.sessions li')];
    expect(rows[0].textContent).toContain('3 × 8 · 65 kg');
    expect(rows[0].querySelector('.pr-chip')).toBeTruthy();
    expect(rows[1].querySelector('.pr-chip')).toBeNull();
  });

  it('switches what the chart shows, and to a table', async () => {
    const { el, harness } = await open(history);
    el.querySelectorAll<HTMLButtonElement>('.kinds button')[1].click();
    await harness.fixture.whenStable();
    expect(el.querySelector('.unit')?.textContent).toContain('reps × weight');

    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Show table'))!.click();
    await harness.fixture.whenStable();
    const cells = [...el.querySelectorAll('tbody tr')].map((tr) => tr.lastElementChild?.textContent?.trim());
    expect(cells).toEqual(['1,560 kg', '1,800 kg']);
  });

  it('says so when the exercise was never logged', async () => {
    const { el } = await open(null);
    expect(el.querySelector('.alert')?.textContent).toContain("haven't logged this exercise");
  });
});
