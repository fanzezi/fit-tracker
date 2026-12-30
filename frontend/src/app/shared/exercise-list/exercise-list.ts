import { ChangeDetectorRef, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { AbstractControl, FormArray, ReactiveFormsModule } from '@angular/forms';
import { ExerciseSummary } from '../../exercises/exercise.models';
import { ExerciseNames, suggestExercises } from '../../exercises/exercise-suggestions';
import { ROUTINE_TYPES, RoutineType, TargetField, fieldInfo } from '../../routines/routine.models';
import { DecimalInput } from '../decimal-input';
import { ExerciseForm, MAX_EXERCISES, MAX_SETS, NAME_MAX, addSet, createExerciseForm, createLoggedExerciseForm } from '../exercise-form';

/** Logged exercises have these per set. */
const SET_FIELDS: TargetField[] = ['reps', 'weightKg'];

/**
 * The editable list of exercises (name + numbers per type), with add / reorder / remove
 * and error messages. Used by the routine editor and the workout logger.
 *
 * The parent owns the FormArray; this component edits it in place.
 */
@Component({
  selector: 'app-exercise-list',
  imports: [ReactiveFormsModule, DecimalInput],
  templateUrl: './exercise-list.html',
  styleUrl: './exercise-list.scss',
})
export class ExerciseList {
  readonly items = input.required<FormArray<ExerciseForm>>();
  readonly type = input.required<RoutineType>();
  /** After the first save attempt, show every error, not just those on touched fields. */
  readonly submitted = input(false);
  /** API errors keyed like "items[0].target.reps". */
  readonly serverErrors = input<Record<string, string>>({});
  /** The word the API uses for the numbers: "target" (routines) or "actual" (workouts). */
  readonly valuesKey = input<'target' | 'actual'>('target');

  protected readonly typeInfo = computed(() => ROUTINE_TYPES[this.type()]);
  /** What you did is logged per set, since the reps can differ; a plan is one line. */
  protected readonly perSet = computed(() => this.valuesKey() === 'actual' && this.typeInfo().fields.includes('sets'));
  protected readonly setFields = SET_FIELDS;
  protected readonly maxSets = MAX_SETS;
  /** The numbers for the exercise as a whole. */
  protected readonly fields = computed(() =>
    this.typeInfo().fields.filter((f) => !this.perSet() || (f !== 'sets' && !SET_FIELDS.includes(f))),
  );
  /** Labels and limits per field, in the person's units. */
  protected readonly fieldInfo = fieldInfo;
  protected readonly maxItems = MAX_EXERCISES;

  // ---- Name suggestions (one open list at a time: the row being typed in) ----

  private readonly names = inject(ExerciseNames);
  private readonly mine = signal<ExerciseSummary[]>([]);
  private namesRequested = false;
  /** The row whose list is open, what is typed there, and the highlighted option (-1: none). */
  protected readonly openRow = signal<number | null>(null);
  private readonly typed = signal('');
  protected readonly active = signal(-1);

  protected readonly suggestions = computed(() => {
    const row = this.openRow();
    if (row === null) return [];
    // Names in the other rows aren't offered again.
    const taken = this.items().controls.filter((_, i) => i !== row).map((c) => c.controls.name.value ?? '');
    return suggestExercises(this.typed(), this.type(), this.mine(), taken);
  });

  protected listId = (row: number) => `item-${row}-suggestions`;
  protected optionId = (row: number, option: number) => `item-${row}-suggestion-${option}`;
  protected expanded = (row: number) => this.openRow() === row && this.suggestions().length > 0;

  protected openSuggestions(row: number): void {
    if (!this.namesRequested) {
      this.namesRequested = true;
      void this.names.load().then((list) => this.mine.set(list));
    }
    this.typed.set(this.items().at(row).controls.name.value ?? '');
    this.active.set(-1);
    this.openRow.set(row);
  }

  protected onType(row: number, event: Event): void {
    this.typed.set((event.target as HTMLInputElement).value);
    this.active.set(-1);
    this.openRow.set(row);
  }

  protected closeSuggestions(): void {
    this.openRow.set(null);
    this.active.set(-1);
  }

  protected onKey(row: number, event: KeyboardEvent): void {
    const count = this.openRow() === row ? this.suggestions().length : 0;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        if (this.openRow() !== row) this.openSuggestions(row);
        const n = this.suggestions().length;
        if (n === 0) return;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        this.active.update((i) => (i < 0 ? (step > 0 ? 0 : n - 1) : (i + step + n) % n));
        return;
      }
      case 'Enter':
        // Pick the highlighted name instead of saving the form.
        if (count > 0 && this.active() >= 0) {
          event.preventDefault();
          this.pick(row, this.suggestions()[this.active()].name);
        }
        return;
      case 'Escape':
        if (count > 0) {
          event.preventDefault();
          event.stopPropagation();
          this.closeSuggestions();
        }
        return;
    }
  }

  /** Fill in the name and move on to the first number of that exercise. */
  protected pick(row: number, name: string): void {
    const control = this.items().at(row).controls.name;
    control.setValue(name);
    control.markAsDirty();
    this.closeSuggestions();
    const hasRows = this.perSet() && this.items().at(row).controls.rows.length > 0;
    document.getElementById(hasRows ? `item-${row}-set-0-reps` : `item-${row}-${this.fields()[0]}`)?.focus();
  }

  private readonly changes = inject(ChangeDetectorRef);

  constructor() {
    // The FormArray stays the same object when the parent swaps the rows, so Angular doesn't notice: redraw.
    effect((onCleanup) => {
      const redraw = this.items().valueChanges.subscribe(() => this.changes.markForCheck());
      onCleanup(() => redraw.unsubscribe());
    });

    // Type-dependent rules (required fields) must be re-checked when the type changes.
    effect(() => {
      this.type();
      untracked(() => this.items().controls.forEach((item) => item.updateValueAndValidity()));
    });
  }

  protected addItem(): void {
    if (this.items().length >= MAX_EXERCISES) return;
    const create = this.valuesKey() === 'actual' ? createLoggedExerciseForm : createExerciseForm;
    this.items().push(create(() => this.type()));
  }

  protected addSet(index: number): void {
    const item = this.items().at(index);
    addSet(item);
    item.markAsDirty(); // Angular only does this for typing
  }

  protected removeSet(index: number, set: number): void {
    const item = this.items().at(index);
    item.controls.rows.removeAt(set);
    item.markAsDirty();
  }

  protected removeItem(index: number): void {
    this.closeSuggestions();
    this.items().removeAt(index);
    this.items().markAsDirty(); // Angular only does this for typing
  }

  protected moveItem(index: number, delta: -1 | 1): void {
    const items = this.items();
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    this.closeSuggestions();
    const control = items.at(index);
    items.removeAt(index, { emitEvent: false });
    items.insert(target, control);
    items.markAsDirty();
  }

  // ---- Error messages ----

  private show(control: AbstractControl): boolean {
    return control.touched || this.submitted();
  }

  private server(key: string): string | undefined {
    return this.serverErrors()[key];
  }

  protected nameError(index: number): string | null {
    const c = this.items().at(index).controls.name;
    const server = this.server(`items[${index}].name`);
    if (server) return server;
    if (!this.show(c)) return null;
    if (c.hasError('required')) return 'Name this exercise.';
    if (c.hasError('maxlength')) return `At most ${NAME_MAX} characters.`;
    return null;
  }

  protected fieldError(index: number, field: TargetField): string | null {
    const group = this.items().at(index);
    const c = group.controls[field];
    const server = this.server(`items[${index}].${this.valuesKey()}.${field}`);
    if (server) return server;
    if (!this.show(c)) return null;

    const wrong = this.numberError(c, field);
    if (wrong) return wrong;
    const missing = group.errors?.['missing'] as TargetField[] | undefined;
    if (missing?.includes(field)) return 'Required';
    return null;
  }

  protected setError(index: number, set: number, field: TargetField): string | null {
    const group = this.items().at(index);
    const c = group.controls.rows.at(set).controls[field as 'reps' | 'weightKg'];
    const key = `items[${index}].sets[${set}]`;
    const server = this.server(`${key}.${field}`) ?? (field === 'reps' ? this.server(key) : undefined);
    if (server) return server;
    if (!this.show(c)) return null;
    const wrong = this.numberError(c, field);
    if (wrong) return wrong;
    const missing = group.errors?.['missingReps'] as number[] | undefined;
    return field === 'reps' && missing?.includes(set) ? 'Required' : null;
  }

  private numberError(c: AbstractControl, field: TargetField): string | null {
    if (c.hasError('number')) return field === 'durationMinutes' ? 'Like 13:10 or 13.5' : 'Enter a number';
    const { min, max } = fieldInfo(field);
    if (c.hasError('min') || c.hasError('max')) return `${min}–${max}`;
    return c.hasError('integer') ? 'Whole number' : null;
  }

  protected itemError(index: number): string | null {
    const item = `items[${index}]`;
    const key = `${item}.${this.valuesKey()}`;
    // Equal sets are sent as one line, so what is wrong with them is about all of them.
    const setKeys = this.perSet() ? [`${item}.sets`, `${key}.sets`, `${key}.reps`, `${key}.weightKg`] : [];
    const server = [key, ...setKeys].map((k) => this.server(k)).find((e) => e);
    if (server) return server;
    const group = this.items().at(index);
    if (group.hasError('noSets') && this.submitted()) return 'Add a set, or a duration.';
    if (group.hasError('oneOf') && this.submitted()) return 'Set a distance, a duration, or both.';
    return null;
  }
}
