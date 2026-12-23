import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { localDate } from '../../mood/mood.models';
import { ExerciseProgress } from '../../workouts/workout.models';
import { ExerciseProgressCard } from './exercise-progress';

function exercise(name: string, over: Partial<ExerciseProgress> = {}): ExerciseProgress {
  return {
    name, timesLogged: 1, lastDate: localDate(), lastSets: 4, lastReps: 10, lastWeightKg: 20,
    bestWeightKg: 20, totalVolumeKg: 800, lastDistanceKm: null, lastDurationMinutes: null, ...over,
  };
}

async function render(exercises: ExerciseProgress[]) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(ExerciseProgressCard);
  fixture.componentRef.setInput('exercises', exercises);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, rows: () => [...el.querySelectorAll('li')].map((li) => li.textContent!.replace(/\s+/g, ' ').trim()) };
}

describe('ExerciseProgressCard', () => {
  it('puts the exercises done most first, with best and total only for repeated ones', async () => {
    const { rows, el } = await render([
      exercise('Squat'),
      exercise('Bench press', { timesLogged: 6, lastWeightKg: null, bestWeightKg: 62.5, totalVolumeKg: 9440 }),
    ]);

    expect(rows()[0]).toMatch(/^Bench press ?4 × 10 ?Today · 6 times ?Best 62.5 kg · 9,440 kg in total$/);
    expect(rows()[1]).toMatch(/^Squat ?4 × 10 · 20 kg ?Today$/);
    expect(el.querySelector('a.all')).toBeNull();
    expect(el.querySelector('li a')?.getAttribute('href')).toBe('/exercises/Bench%20press');
  });

  it('shows six and links to all the others', async () => {
    const { rows, el } = await render(Array.from({ length: 8 }, (_, i) => exercise(`Exercise ${i}`)));
    expect(rows().length).toBe(6);
    const all = el.querySelector('a.all')!;
    expect(all.textContent).toContain('All 8 exercises');
    expect(all.getAttribute('href')).toBe('/exercises');
  });

  it('explains itself when nothing is logged', async () => {
    const { el } = await render([]);
    expect(el.textContent).toContain('Exercises you log show up here');
  });
});
