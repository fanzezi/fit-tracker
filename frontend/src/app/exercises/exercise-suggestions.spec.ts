import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormArray, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RoutineType } from '../routines/routine.models';
import { ExerciseForm, createExerciseForm } from '../shared/exercise-form';
import { ExerciseList } from '../shared/exercise-list/exercise-list';
import { ExerciseSummary } from './exercise.models';
import { suggestExercises } from './exercise-suggestions';

const mine: ExerciseSummary[] = [
  { name: 'Bench press', type: 'Gym', timesLogged: 6, firstDate: '2026-11-02', lastDate: '2026-12-17', lastWeightKg: null },
  { name: 'Incline bench press', type: 'Gym', timesLogged: 2, firstDate: '2026-11-10', lastDate: '2026-12-01', lastWeightKg: null },
  { name: 'Squat', type: 'Gym', timesLogged: 9, firstDate: '2026-11-02', lastDate: '2026-12-20', lastWeightKg: null },
  { name: 'Easy run', type: 'Running', timesLogged: 1, firstDate: '2026-12-08', lastDate: '2026-12-08', lastWeightKg: null },
];
const names = (list: { name: string }[]) => list.map((s) => s.name);

describe('suggestExercises', () => {
  it('offers yours first, then common ones, best match first', () => {
    const list = suggestExercises('bench', 'Gym', mine);
    expect(names(list)).toEqual(['Bench press', 'Incline bench press', 'Dumbbell bench press']);
    expect(list[0].detail).toBe('6 times · last 17 Dec');
    expect(list[2].detail).toBeNull();
    expect(list[0].parts).toEqual([
      { text: 'Bench', match: true },
      { text: ' press', match: false },
    ]);
  });

  it('matches the start of any word, and anywhere inside', () => {
    expect(names(suggestExercises('pre', 'Gym', [])).slice(0, 3)).toEqual(['Bench press', 'Incline bench press', 'Dumbbell bench press']);
    expect(names(suggestExercises('ench', 'Gym', mine))).toContain('Bench press');
    expect(suggestExercises('zzz', 'Gym', mine)).toEqual([]);
  });

  it('with nothing typed, shows your most logged of this type', () => {
    expect(names(suggestExercises('', 'Gym', mine))).toEqual(['Squat', 'Bench press', 'Incline bench press']);
    expect(names(suggestExercises('  ', 'Running', mine))).toEqual(['Easy run']);
  });

  it('includes your exercises of other types after this type', () => {
    expect(names(suggestExercises('run', 'Gym', mine))).toEqual(['Easy run', 'Crunches']); // yours first
    expect(names(suggestExercises('easy', 'Running', mine))).toEqual(['Easy run']);
  });

  it('leaves out names already in the list, what is typed exactly, and duplicates', () => {
    expect(names(suggestExercises('bench', 'Gym', mine, ['bench press ']))).not.toContain('Bench press');
    expect(names(suggestExercises('Squat', 'Gym', mine))).not.toContain('Squat');
    // "Squat" is yours, so the common "Squat" isn't added again.
    expect(names(suggestExercises('squ', 'Gym', mine)).filter((n) => n === 'Squat')).toHaveLength(1);
    expect(suggestExercises('e', 'Gym', mine, [], 4)).toHaveLength(4);
  });
});

@Component({
  imports: [ReactiveFormsModule, ExerciseList],
  template: `<form [formGroup]="form" (ngSubmit)="submitted = submitted + 1"><app-exercise-list [items]="form.controls.items" [type]="type()" /></form>`,
})
class Host {
  readonly type = signal<RoutineType>('Gym');
  submitted = 0;
  readonly form = new FormGroup({
    items: new FormArray<ExerciseForm>([createExerciseForm(() => this.type()), createExerciseForm(() => this.type(), 'Squat')]),
  });
}

describe('ExerciseList suggestions', () => {
  async function render() {
    TestBed.configureTestingModule({ imports: [Host], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#item-0-name')!;
    const update = async () => {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const type = async (text: string) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await update();
    };
    const key = async (k: string) => {
      const event = new KeyboardEvent('keydown', { key: k, cancelable: true, bubbles: true });
      input.dispatchEvent(event);
      await update();
      return event;
    };
    const options = () => [...el.querySelectorAll('#item-0-suggestions [role=option]')].map((o) => o.querySelector('.suggestion-name')?.textContent);

    input.dispatchEvent(new Event('focus'));
    http.expectOne('/api/exercises').flush(mine);
    await update();
    return { fixture, http, el, input, type, key, options, update };
  }

  it('opens on focus with your most logged, leaving out names already in the list', async () => {
    const { input, options } = await render();
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(options()).toEqual(['Bench press', 'Incline bench press']); // Squat is in row 2
  });

  it('filters as you type, and fetches your exercises only once', async () => {
    const { type, options, input, http } = await render();
    await type('dumb');
    expect(options()).toEqual(['Dumbbell bench press', 'Dumbbell shoulder press', 'Dumbbell row']);
    input.dispatchEvent(new Event('blur'));
    input.dispatchEvent(new Event('focus'));
    http.expectNone('/api/exercises');
  });

  it('picks with the arrow keys and Enter, without saving the form', async () => {
    const { fixture, el, type, key, input, options } = await render();
    await type('bench');
    await key('ArrowDown');
    await key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe('item-0-suggestion-1');
    expect(el.querySelector('#item-0-suggestion-1')?.getAttribute('aria-selected')).toBe('true');

    const enter = await key('Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.submitted).toBe(0);
    expect(fixture.componentInstance.form.value.items![0].name).toBe('Incline bench press');
    expect(options()).toEqual([]);
    expect(document.activeElement?.id).toBe('item-0-sets'); // on to the numbers
  });

  it('picks with a click, and closes on Esc', async () => {
    const { fixture, el, type, key, input, options } = await render();
    await type('squ');
    expect(options()).toEqual(['Front squat', 'Goblet squat', 'Bulgarian split squat']); // Squat is in row 2
    await key('Escape');
    expect(input.getAttribute('aria-expanded')).toBe('false');

    await type('front');
    el.querySelector<HTMLElement>('#item-0-suggestion-0')!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.form.value.items![0].name).toBe('Front squat');
  });

  it('still suggests common names when your history cannot load', async () => {
    TestBed.configureTestingModule({ imports: [Host], providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#item-0-name')!;
    input.dispatchEvent(new Event('focus'));
    http.expectOne('/api/exercises').flush('down', { status: 500, statusText: 'Error' });
    await new Promise((r) => setTimeout(r));
    input.value = 'plan';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role=option]')?.textContent).toContain('Plank');
  });
});
