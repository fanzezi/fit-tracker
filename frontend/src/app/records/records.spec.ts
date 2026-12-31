import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { addDays, localDate } from '../mood/mood.models';
import { ExerciseRecords, formatRecord } from './record.models';
import { RecordsPage } from './records-page/records-page';

describe('formatRecord', () => {
  it.each([
    ['HeaviestWeight', 62.5, '62.5 kg'],
    ['MostVolume', 9440, '9,440 kg'],
    ['MostReps', 20, '20 reps'],
    ['FastestPace', 5.5, '5:30 /km'],
    ['FastestPace', 5.999, '6:00 /km'],
    ['LongestDuration', 45, '45 min'],
    ['LongestDuration', 45.25, '45:15 min'],
    ['LongestDistance', 5.25, '5.25 km'],
  ] as const)('%s %d → %s', (kind, value, text) => expect(formatRecord(kind, value)).toBe(text));
});

describe('RecordsPage', () => {
  const today = localDate();
  const records: ExerciseRecords[] = [
    {
      exercise: 'Bench press',
      latestDate: today,
      records: [
        { kind: 'HeaviestWeight', value: 65, date: today, workoutId: 'w2', workoutName: 'Push day', previous: 62.5 },
        { kind: 'OneRepMax', value: 80, date: addDays(today, -30), workoutId: 'w1', workoutName: 'Push day', previous: null },
      ],
    },
    {
      exercise: 'Run',
      latestDate: addDays(today, -20),
      records: [{ kind: 'LongestDistance', value: 10, date: addDays(today, -20), workoutId: 'w3', workoutName: 'Long run', previous: 8 }],
    },
  ];

  async function render(answer: ExerciseRecords[]) {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(RecordsPage);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne('/api/records').flush(answer);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists each exercise with its records and marks this week’s new ones', async () => {
    const { el } = await render(records);

    const cards = el.querySelectorAll('.grid > .card');
    expect([...cards].map((c) => c.querySelector('h2 a')?.getAttribute('href'))).toEqual(['/exercises/Bench%20press', '/exercises/Run']);
    expect(cards[0].querySelectorAll('.row')[0].textContent).toContain('65 kg');
    expect(cards[0].querySelectorAll('.new').length).toBe(1); // the first-ever 1RM isn't "new"
    expect(el.querySelector('.new-count')?.textContent).toContain('1 new record this week');
  });

  it('finds an exercise by name', async () => {
    const { el, fixture } = await render(records);
    const input = el.querySelector<HTMLInputElement>('input[type=search]')!;
    input.value = 'ru';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect([...el.querySelectorAll('.grid h2')].map((h) => h.textContent?.replace('›', '').trim())).toEqual(['Run']);
  });

  it('explains what to do when there are none', async () => {
    const { el } = await render([]);
    expect(el.textContent).toContain('No records yet');
  });
});
