import { Icon } from '../../shared/icon';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { FormArray, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { localDate } from '../../mood/mood.models';
import { ROUTINE_TYPE_LIST, RoutineSummary, RoutineType, Target } from '../../routines/routine.models';
import { RoutinesService } from '../../routines/routines.service';
import { ExerciseList } from '../../shared/exercise-list/exercise-list';
import { ExerciseForm, NAME_MAX, NOTES_MAX, createExerciseForm, exerciseValue } from '../../shared/exercise-form';
import { serverErrorMap } from '../../shared/server-errors';
import { ProgramDayView } from '../../programs/program-day/program-day';
import { ProgramDayContext, dayTitle } from '../../programs/program.models';
import { ProgramsService } from '../../programs/programs.service';
import { SaveWorkoutRequest } from '../workout.models';
import { WorkoutDoneService } from '../workout-done/workout-done.service';
import { WorkoutsService } from '../workouts.service';

/**
 * Log a workout you did. /workouts/new?routineId=…&date=… starts from a routine
 * (its planned numbers become the starting values); /workouts/:id edits one.
 */
@Component({
  selector: 'app-workout-editor',
  imports: [Icon, ReactiveFormsModule, RouterLink, ExerciseList, ProgramDayView],
  templateUrl: './workout-editor.html',
  styleUrl: './workout-editor.scss',
})
export class WorkoutEditorPage implements OnInit {
  private readonly confirm = inject(ConfirmService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(WorkoutsService);
  private readonly routinesApi = inject(RoutinesService);
  private readonly router = inject(Router);
  private readonly celebration = inject(WorkoutDoneService);
  private readonly programsApi = inject(ProgramsService);
  private linkedDayId: string | null = null;

  /** Route param (editing). */
  readonly id = input<string>();
  /** Query params (new workout). */
  readonly routineId = input<string>();
  readonly date = input<string>();
  /** A day of the program you follow ("Start workout" on Programs or the dashboard). */
  readonly programDayId = input<string>();

  protected readonly today = localDate();
  protected readonly typeList = ROUTINE_TYPE_LIST;
  protected readonly routines = httpResource<RoutineSummary[]>(() => '/api/routines');

  protected readonly form = this.fb.group({
    date: [this.today, Validators.required],
    routineId: this.fb.control<string | null>(null),
    name: ['', [Validators.required, Validators.maxLength(NAME_MAX)]],
    type: this.fb.control<RoutineType>('Gym'),
    notes: ['', Validators.maxLength(NOTES_MAX)],
    items: new FormArray<ExerciseForm>([]),
  });

  protected readonly type = toSignal(this.form.controls.type.valueChanges, {
    initialValue: this.form.controls.type.value,
  });

  protected readonly isNew = computed(() => !this.id());
  /** The program day this workout completes, shown as a plan card. */
  protected readonly programDay = signal<ProgramDayContext | null>(null);
  protected readonly dayTitle = dayTitle;
  protected readonly loading = signal(false);
  protected readonly notFound = signal(false);
  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly generalError = signal<string | null>(null);
  protected readonly serverErrors = signal<Record<string, string>>({});

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (Object.keys(this.serverErrors()).length) this.serverErrors.set({});
    });
  }

  get items(): FormArray<ExerciseForm> {
    return this.form.controls.items;
  }

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (id) {
      await this.loadWorkout(id);
      return;
    }

    const date = this.date();
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= this.today) {
      this.form.controls.date.setValue(date);
    }

    const programDayId = this.programDayId();
    const routineId = this.routineId();
    if (programDayId) {
      await this.startFromProgramDay(programDayId);
    } else if (routineId) {
      await this.startFromRoutine(routineId);
    } else {
      this.items.push(this.newExercise());
    }
  }

  private async loadWorkout(id: string): Promise<void> {
    this.loading.set(true);
    try {
      const w = await this.api.get(id);
      if (w.perSet || w.inProgress) {
        await this.router.navigate(['/workouts', id, 'focus'], { replaceUrl: true });
        return;
      }
      this.form.patchValue({ date: w.date, routineId: w.routineId, name: w.name, type: w.type, notes: w.notes ?? '' });
      w.items.forEach((item) => this.items.push(this.newExercise(item.name, item.actual)));
      if (w.programDayId) {
        // Only for the plan card; if it can't be loaded the link is still kept.
        this.programDay.set(await this.programsApi.day(w.programDayId).catch(() => null));
        this.linkedDayId = w.programDayId;
      }
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) this.notFound.set(true);
      else this.generalError.set("Couldn't load this workout.");
    } finally {
      this.loading.set(false);
    }
  }

  /** Copies a routine's name, type and exercises (planned numbers) into the form. */
  protected async startFromRoutine(routineId: string | null): Promise<void> {
    this.form.controls.routineId.setValue(routineId);
    if (!routineId) return;

    this.loading.set(true);
    try {
      const routine = await this.routinesApi.get(routineId);
      this.form.patchValue({ name: routine.name, type: routine.type });
      this.items.clear();
      routine.items.forEach((item) => this.items.push(this.newExercise(item.name, item.target)));
      if (this.items.length === 0) this.items.push(this.newExercise());
    } catch {
      this.form.controls.routineId.setValue(null);
      this.generalError.set("Couldn't load that routine.");
    } finally {
      this.loading.set(false);
    }
  }

  /** Copies a program day's exercises (planned sets/reps/minutes) into the form. */
  private async startFromProgramDay(dayId: string): Promise<void> {
    this.loading.set(true);
    try {
      const ctx = await this.programsApi.day(dayId);
      this.programDay.set(ctx);
      this.linkedDayId = dayId;
      const name = `${ctx.programName} · ${dayTitle(ctx.day)}`;
      this.form.patchValue({ name: name.slice(0, NAME_MAX), type: 'Gym' });
      ctx.day.items.forEach((item) =>
        this.items.push(
          this.newExercise(item.name, { sets: item.sets, reps: item.reps, durationMinutes: item.durationMinutes }),
        ),
      );
    } catch {
      this.generalError.set("Couldn't load that program day.");
      this.items.push(this.newExercise());
    } finally {
      this.loading.set(false);
    }
  }

  /** Log this as an ordinary workout instead: the program day stays next in line. */
  protected unlinkProgramDay(): void {
    this.programDay.set(null);
    this.linkedDayId = null;
  }

  private newExercise(name = '', values: Target = {}): ExerciseForm {
    return createExerciseForm(() => this.form.controls.type.value, name, values);
  }

  protected fieldError(field: 'name' | 'date'): string | null {
    const server = this.serverErrors()[field];
    if (server) return server;
    const c = this.form.controls[field];
    if (!c.touched && !this.submitted()) return null;
    if (c.hasError('required')) return field === 'name' ? 'Give this workout a name.' : 'Pick a day.';
    if (c.hasError('maxlength')) return `At most ${NAME_MAX} characters.`;
    return null;
  }

  private toRequest(): SaveWorkoutRequest {
    const v = this.form.getRawValue();
    return {
      date: v.date,
      routineId: v.routineId,
      name: v.name.trim(),
      type: v.type,
      notes: v.notes.trim() || null,
      programDayId: this.linkedDayId,
      items: this.items.controls.map((item) => {
        const { name, values } = exerciseValue(item, v.type);
        return { name, actual: values };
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
      const saved = id ? await this.api.update(id, request) : await this.api.create(request);
      // "Good job!" once, when the workout is first logged (not on later edits).
      if (!id) this.celebration.celebrate(saved);
      // On to Stats, showing the day it was logged on (the "Good job!" screen opens on top).
      await this.router.navigate(['/stats'], { queryParams: { date: saved.date } });
    } catch (err) {
      const fieldErrors = serverErrorMap(err);
      if (fieldErrors) {
        this.serverErrors.set(fieldErrors);
        this.generalError.set('Please fix the highlighted fields.');
      } else {
        this.generalError.set("Couldn't save. Please try again.");
      }
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const id = this.id();
    if (!id) return;
    const yes = await this.confirm.ask({
      icon: 'trash',
      title: 'Delete this workout?',
      message: `The workout from ${this.form.controls.date.value} is deleted. This can't be undone.`,
      confirmLabel: 'Delete workout',
      tone: 'danger',
    });
    if (!yes) return;

    this.saving.set(true);
    try {
      await this.api.delete(id);
      await this.router.navigate(['/stats'], { queryParams: { date: this.form.controls.date.value } });
    } catch {
      this.generalError.set("Couldn't delete. Please try again.");
    } finally {
      this.saving.set(false);
    }
  }
}
