import { Icon } from '../../shared/icon';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormArray, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ExerciseList } from '../../shared/exercise-list/exercise-list';
import { ExerciseForm, NAME_MAX, NOTES_MAX, createExerciseForm, exerciseValue } from '../../shared/exercise-form';
import { serverErrorMap } from '../../shared/server-errors';
import { ROUTINE_TYPE_LIST, RoutineType, SaveRoutineRequest, Target } from '../routine.models';
import { RoutinesService } from '../routines.service';

@Component({
  selector: 'app-routine-editor',
  imports: [Icon, ReactiveFormsModule, RouterLink, ExerciseList],
  templateUrl: './routine-editor.html',
  styleUrl: './routine-editor.scss',
})
export class RoutineEditorPage implements OnInit {
  private readonly confirm = inject(ConfirmService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(RoutinesService);
  private readonly router = inject(Router);

  /** Route param: missing on /routines/new. */
  readonly id = input<string>();

  protected readonly typeList = ROUTINE_TYPE_LIST;

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(NAME_MAX)]],
    type: this.fb.control<RoutineType>('Gym'),
    notes: ['', Validators.maxLength(NOTES_MAX)],
    items: new FormArray<ExerciseForm>([]),
  });

  protected readonly type = toSignal(this.form.controls.type.valueChanges, {
    initialValue: this.form.controls.type.value,
  });

  protected readonly isNew = computed(() => !this.id());
  protected readonly loading = signal(false);
  protected readonly notFound = signal(false);
  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly generalError = signal<string | null>(null);
  /** Errors from the API keyed by path, e.g. "items[0].target.reps". */
  protected readonly serverErrors = signal<Record<string, string>>({});

  constructor() {
    // Server errors describe the old values: drop them as soon as the user edits.
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (Object.keys(this.serverErrors()).length) this.serverErrors.set({});
    });
  }

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (!id) {
      this.items.push(this.newExercise());
      return;
    }

    this.loading.set(true);
    try {
      const routine = await this.api.get(id);
      this.form.patchValue({ name: routine.name, type: routine.type, notes: routine.notes ?? '' });
      routine.items.forEach((item) => this.items.push(this.newExercise(item.name, item.target)));
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) {
        this.notFound.set(true);
      } else {
        this.generalError.set("Couldn't load this routine.");
      }
    } finally {
      this.loading.set(false);
    }
  }

  get items(): FormArray<ExerciseForm> {
    return this.form.controls.items;
  }

  private newExercise(name = '', values: Target = {}): ExerciseForm {
    return createExerciseForm(() => this.form.controls.type.value, name, values);
  }

  protected nameError(): string | null {
    const c = this.form.controls.name;
    if (this.serverErrors()['name']) return this.serverErrors()['name'];
    if (!c.touched && !this.submitted()) return null;
    if (c.hasError('required')) return 'Give your routine a name.';
    if (c.hasError('maxlength')) return `At most ${NAME_MAX} characters.`;
    return null;
  }

  private toRequest(): SaveRoutineRequest {
    const value = this.form.getRawValue();
    return {
      name: value.name.trim(),
      type: value.type,
      notes: value.notes.trim() || null,
      items: this.items.controls.map((item) => {
        const { name, values } = exerciseValue(item, value.type);
        return { name, target: values };
      }),
    };
  }

  protected async save(): Promise<void> {
    this.submitted.set(true);
    this.generalError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    this.saving.set(true);
    try {
      const request = this.toRequest();
      const id = this.id();
      if (id) {
        await this.api.update(id, request);
      } else {
        await this.api.create(request);
      }
      await this.router.navigateByUrl('/routines');
    } catch (err) {
      this.handleSaveError(err);
    } finally {
      this.saving.set(false);
    }
  }

  private handleSaveError(err: unknown): void {
    const fieldErrors = serverErrorMap(err);
    if (fieldErrors) {
      this.serverErrors.set(fieldErrors);
      this.generalError.set('Please fix the highlighted fields.');
    } else if (err instanceof HttpErrorResponse && err.status === 404) {
      this.generalError.set('This routine no longer exists.');
    } else {
      this.generalError.set("Couldn't save. Please try again.");
    }
  }

  protected async remove(): Promise<void> {
    const id = this.id();
    if (!id) return;
    const name = this.form.controls.name.value || 'this routine';
    const yes = await this.confirm.ask({
      icon: 'pencil',
      title: `Delete "${name}"?`,
      message: "This can't be undone. Workouts you logged with it stay.",
      confirmLabel: 'Delete routine',
      tone: 'danger',
    });
    if (!yes) return;

    this.saving.set(true);
    try {
      await this.api.delete(id);
      await this.router.navigateByUrl('/routines');
    } catch {
      this.generalError.set("Couldn't delete. Please try again.");
    } finally {
      this.saving.set(false);
    }
  }
}
