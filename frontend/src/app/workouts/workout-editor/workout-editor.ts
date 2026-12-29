import { Icon } from '../../shared/icon';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { FormArray, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { daysAgo } from '../../dashboard/calendar';
import { addDays, localDate } from '../../mood/mood.models';
import { ROUTINE_TYPES, ROUTINE_TYPE_LIST, RoutineSummary, RoutineType, Target } from '../../routines/routine.models';
import { RoutinesService } from '../../routines/routines.service';
import { ExerciseList } from '../../shared/exercise-list/exercise-list';
import { ExerciseForm, NAME_MAX, NOTES_MAX, createExerciseForm, exerciseValue } from '../../shared/exercise-form';
import { serverErrorMap } from '../../shared/server-errors';
import { ProgramDayView } from '../../programs/program-day/program-day';
import { ExerciseNames } from '../../exercises/exercise-suggestions';
import { ActiveProgram, ProgramDayContext, ProgramDetail, dayTitle } from '../../programs/program.models';
import { ProgramsService } from '../../programs/programs.service';
import { SaveWorkoutRequest, WorkoutSummary } from '../workout.models';
import { FocusService } from '../focus.service';
import { WorkoutDoneService } from '../workout-done/workout-done.service';
import { WorkoutsService } from '../workouts.service';

/** Used when the name is left empty. */
const DEFAULT_NAMES: Record<RoutineType, string> = {
  Gym: 'Gym workout',
  Yoga: 'Yoga session',
  Running: 'Run',
  Other: 'Workout',
};

/** Exercises are matched by name, ignoring case, like the API does. */
const exerciseKey = (name: string) => name.trim().toLowerCase();

const RECENT_SHOWN = 3;
const ROUTINES_SHOWN = 5;

/**
 * Log a workout you did. One tap fills it in: the next program day, a recent workout (what you did then) or a
 * routine (its planned numbers). /workouts/new?routineId=…, ?programDayId=… and ?date=… do that from a link;
 * /workouts/:id edits a workout.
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
  private readonly focusApi = inject(FocusService);
  private readonly router = inject(Router);
  private readonly celebration = inject(WorkoutDoneService);
  private readonly programsApi = inject(ProgramsService);
  private readonly exerciseNames = inject(ExerciseNames);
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
  protected readonly yesterday = addDays(this.today, -1);
  protected readonly ago = (date: string) => daysAgo(date, this.today);

  // What a new workout can be filled in from. If one can't be loaded, it just isn't offered.
  private readonly routinesResource = httpResource<RoutineSummary[]>(() => (this.id() ? undefined : '/api/routines'));
  private readonly programResource = httpResource<ActiveProgram | null>(() =>
    this.id() ? undefined : '/api/programs/active',
  );
  /** The last 30 days, newest first. */
  private readonly recentResource = httpResource<WorkoutSummary[]>(() => (this.id() ? undefined : '/api/workouts'));

  private readonly program = computed(() => (this.programResource.hasValue() ? this.programResource.value() : null));
  protected readonly nextDay = computed(() => this.program()?.nextDay ?? null);
  private readonly daysResource = httpResource<ProgramDetail>(() =>
    this.nextDay() ? `/api/programs/${this.program()!.programId}` : undefined,
  );
  /** The days not done yet, after the next one. */
  protected readonly otherDays = computed(() =>
    this.daysResource.hasValue()
      ? this.daysResource.value().days.filter((d) => !d.done && d.id !== this.nextDay()?.id)
      : [],
  );

  /** The latest workouts with different names. Not the program's: its next day is offered instead. */
  protected readonly recent = computed(() => {
    // Wait for the program, so its workouts don't show for a moment.
    if (this.programResource.isLoading() || !this.recentResource.hasValue()) return [];
    const program = this.program();
    const seen = new Set<string>();
    return this.recentResource
      .value()
      .filter((w) => {
        const name = w.name.trim().toLowerCase();
        if (seen.has(name) || (program && w.name.startsWith(`${program.name} · `))) return false;
        seen.add(name);
        return true;
      })
      .slice(0, RECENT_SHOWN);
  });

  protected readonly allRoutines = signal(false);
  protected readonly routines = computed(() => (this.routinesResource.hasValue() ? this.routinesResource.value() : []));
  /** The first few, and always the one that is picked. */
  protected readonly visibleRoutines = computed(() =>
    this.routines().filter((r, i) => this.allRoutines() || i < ROUTINES_SHOWN || r.id === this.picked()),
  );

  /** The id of the program day, workout or routine the form was filled in from. */
  protected readonly picked = signal<string | null>(null);
  protected readonly filledFrom = signal('');
  /** Some weights below are suggestions from last time: say so, since they get saved as what you did. */
  protected readonly suggestedWeights = signal(false);
  /** Some sets differed last time, which one line per exercise can't hold: those numbers are left empty. */
  protected readonly variedSets = signal(false);
  /** The choices fold away once one is picked, so the exercises are close by. */
  protected readonly choosing = signal(false);
  protected readonly showChoices = computed(() => this.picked() === null || this.choosing());

  protected readonly form = this.fb.group({
    date: [this.today, Validators.required],
    routineId: this.fb.control<string | null>(null),
    name: ['', Validators.maxLength(NAME_MAX)],
    type: this.fb.control<RoutineType>('Gym'),
    notes: ['', Validators.maxLength(NOTES_MAX)],
    items: new FormArray<ExerciseForm>([]),
  });

  protected readonly type = toSignal(this.form.controls.type.valueChanges, {
    initialValue: this.form.controls.type.value,
  });

  protected readonly day = toSignal(this.form.controls.date.valueChanges, {
    initialValue: this.form.controls.date.value,
  });

  protected readonly isNew = computed(() => !this.id());

  /** Name and type are already right when the form was filled in from something. */
  protected readonly detailsOpen = signal(false);
  protected readonly showDetails = computed(() => !this.isNew() || this.picked() === null || this.detailsOpen());
  protected readonly notesOpen = signal(false);
  protected readonly showNotes = computed(() => !this.isNew() || this.notesOpen());
  protected readonly defaultName = computed(() => DEFAULT_NAMES[this.type()]);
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
    if (programDayId) await this.fill('day', programDayId);
    else if (routineId) await this.fill('routine', routineId);
    if (this.items.length === 0) this.items.push(this.newExercise());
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

  protected setDay(day: string): void {
    this.form.controls.date.setValue(day);
  }

  /** Fills in the form from what you tapped. Asks first if that would replace something you typed or changed. */
  protected async pick(from: 'day' | 'workout' | 'routine' | 'blank', id: string | null = null): Promise<void> {
    // Already picked (null: "Something else"): keep the form as it is.
    if (id === this.picked()) {
      this.choosing.set(false);
      return;
    }
    const name = this.form.controls.name;
    if (this.items.dirty || (name.dirty && name.value.trim())) {
      const yes = await this.confirm.ask({
        icon: 'pencil',
        title: 'Replace what you filled in?',
        message: 'The name and exercises in the form are replaced.',
        confirmLabel: 'Replace',
        cancelLabel: 'Keep mine',
      });
      if (!yes) return;
    }
    if (from === 'blank' || id === null) this.setContent(null, '', this.form.controls.type.value, null, [this.newExercise()]);
    else await this.fill(from, id);
    // The tapped button is gone now: keep the keyboard focus here.
    setTimeout(() => document.getElementById('pick-other')?.focus({ preventScroll: true }));
  }

  protected async pickOtherDay(select: HTMLSelectElement): Promise<void> {
    if (select.value) await this.pick('day', select.value);
    // Kept what you typed, or it couldn't load: show the day that is really picked, if any.
    select.value = this.otherDays().find((d) => d.id === this.picked())?.id ?? '';
  }

  /** The form keeps what it had if loading fails. */
  private async fill(from: 'day' | 'workout' | 'routine', id: string): Promise<void> {
    this.loading.set(true);
    this.generalError.set(null);
    try {
      if (from === 'day') {
        const [ctx, last] = await Promise.all([this.programsApi.day(id), this.lastWeights()]);
        const exercises = ctx.day.items.map((i) =>
          this.newExercise(i.name, {
            sets: i.sets,
            reps: i.reps,
            durationMinutes: i.durationMinutes,
            weightKg: last.get(exerciseKey(i.name)),
          }),
        );
        this.setContent(id, `${ctx.programName} · ${dayTitle(ctx.day)}`.slice(0, NAME_MAX), 'Gym', null, exercises);
        this.programDay.set(ctx);
        this.linkedDayId = id;
        this.suggestedWeights.set(ctx.day.items.some((i) => last.has(exerciseKey(i.name))));
      } else if (from === 'routine') {
        const [routine, last] = await Promise.all([this.routinesApi.get(id), this.lastWeights()]);
        const usesWeight = ROUTINE_TYPES[routine.type].fields.includes('weightKg');
        // Like focus mode: the weight you used last time goes before the planned one.
        const exercises = routine.items.map((i) =>
          this.newExercise(i.name, { ...i.target, weightKg: last.get(exerciseKey(i.name)) ?? i.target.weightKg }),
        );
        this.setContent(id, routine.name, routine.type, id, exercises);
        this.suggestedWeights.set(usesWeight && routine.items.some((i) => last.has(exerciseKey(i.name))));
      } else {
        const w = await this.api.get(id);
        // Set by set (focus mode): `actual` is a summary with the heaviest weight, not what every set was.
        const sets = w.perSet ? new Map((await this.focusApi.get(id)).entries.map((e) => [e.id, e.sets])) : null;
        const weightsDiffer = (itemId: string) => new Set(sets?.get(itemId)?.map((s) => s.weightKg)).size > 1;
        const repsDiffer = (itemId: string) => new Set(sets?.get(itemId)?.map((s) => s.reps)).size > 1;
        const exercises = w.items.map((i) =>
          this.newExercise(i.name, weightsDiffer(i.id) ? { ...i.actual, weightKg: null } : i.actual),
        );
        this.setContent(id, w.name, w.type, w.routineId, exercises);
        this.variedSets.set(w.items.some((i) => weightsDiffer(i.id) || repsDiffer(i.id)));
      }
    } catch {
      const what = { day: 'program day', routine: 'routine', workout: 'workout' }[from];
      this.generalError.set(`Couldn't load that ${what}.`);
    } finally {
      this.loading.set(false);
    }
  }

  /** Per exercise you've lifted: the weight last time, in kg. Empty if it can't be loaded: the form works without. */
  private async lastWeights(): Promise<Map<string, number>> {
    const weights = new Map<string, number>();
    for (const e of await this.exerciseNames.load()) {
      if (e.lastWeightKg != null) weights.set(exerciseKey(e.name), e.lastWeightKg);
    }
    return weights;
  }

  private setContent(
    picked: string | null,
    name: string,
    type: RoutineType,
    routineId: string | null,
    exercises: ExerciseForm[],
  ): void {
    this.programDay.set(null);
    this.linkedDayId = null;
    this.picked.set(picked);
    this.filledFrom.set(name);
    this.suggestedWeights.set(false);
    this.variedSets.set(false);
    this.choosing.set(false);
    this.detailsOpen.set(false);
    this.submitted.set(false);
    this.form.patchValue({ name, type, routineId });
    this.items.clear();
    (exercises.length ? exercises : [this.newExercise()]).forEach((e) => this.items.push(e));
    this.items.markAsPristine();
    this.form.controls.name.markAsPristine();
  }

  /**
   * Log this as an ordinary workout instead: the program day stays next in line. The exercises stay, but the day is
   * no longer picked, so you can pick it again.
   */
  protected unlinkProgramDay(): void {
    this.picked.set(null);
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
    if (c.hasError('required')) return 'Pick a day.';
    if (c.hasError('maxlength')) return `At most ${NAME_MAX} characters.`;
    return null;
  }

  private toRequest(): SaveWorkoutRequest {
    const v = this.form.getRawValue();
    return {
      date: v.date,
      routineId: v.routineId,
      name: v.name.trim() || DEFAULT_NAMES[v.type],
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
    if (this.form.controls.name.invalid) this.detailsOpen.set(true); // its error shows there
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
        if (fieldErrors['name'] || fieldErrors['type']) this.detailsOpen.set(true);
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
