import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { formatShortDate } from '../../shared/format';
import { weightForForm, weightFromForm, weightIn, weightUnit } from '../../shared/units';
import { FocusService } from '../focus.service';
import { WorkoutDoneService } from '../workout-done/workout-done.service';
import { FocusEntry, FocusWorkout, SetLog, describeSet } from '../workout.models';

/**
 * /workouts/:id/focus — one exercise at a time. Every logged set is saved straight away, so
 * the workout can be resumed on any device until you press Finish.
 */
@Component({
  selector: 'app-focus',
  imports: [RouterLink],
  templateUrl: './focus.html',
  styleUrl: './focus.scss',
})
export class FocusPage implements OnInit {
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(FocusService);
  private readonly router = inject(Router);
  private readonly celebration = inject(WorkoutDoneService);

  readonly id = input.required<string>();

  protected readonly workout = signal<FocusWorkout | null>(null);
  protected readonly index = signal(0);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saveError = signal<string | null>(null);
  protected readonly inputError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly busy = signal(false);
  protected readonly overview = signal(false);
  /** "+ Add set" pressed: show an input row beyond the plan. */
  protected readonly extraSet = signal(false);

  protected readonly draftReps = signal<number | null>(null);
  /** In the person's unit (kg or lb). */
  protected readonly draftKg = signal<number | null>(null);
  /** The stored kg it was filled from, kept as is when the number isn't changed. */
  private prefilledKg: number | null = null;
  protected readonly weightUnit = weightUnit;
  protected readonly draftMinutes = signal<number | null>(null);

  protected readonly describeSet = describeSet;
  protected readonly shortDate = formatShortDate;

  protected readonly entry = computed(() => this.workout()?.entries[this.index()] ?? null);
  protected readonly isLast = computed(() => this.index() === (this.workout()?.entries.length ?? 0) - 1);

  /** A timed exercise (cardio): one row with minutes instead of reps and kg. */
  protected readonly timed = computed(() => {
    const e = this.entry();
    return !!e && e.plan.durationMinutes != null && e.plan.reps == null && e.plan.sets == null;
  });

  protected readonly plannedSets = computed(() => {
    const e = this.entry();
    if (!e) return 0;
    return Math.max(e.plan.sets ?? (this.timed() ? 1 : 0), e.sets.length);
  });

  protected readonly showInput = computed(() => {
    const e = this.entry();
    return !!e && (e.sets.length < this.plannedSets() || this.extraSet());
  });

  /** Planned sets still to come after the one being entered. */
  protected readonly upcoming = computed(() => {
    const e = this.entry();
    if (!e) return [];
    const from = e.sets.length + 1;
    return Array.from({ length: Math.max(0, this.plannedSets() - from) }, (_, i) => from + i + 1);
  });

  /** Superset partners of the current exercise ("A1", "A2"), in order. */
  protected readonly superset = computed(() => {
    const w = this.workout();
    const e = this.entry();
    if (!w || !e || e.supersetGroup == null) return null;
    const groups = [...new Set(w.entries.filter((x) => x.supersetGroup != null).map((x) => x.supersetGroup))];
    const letter = String.fromCharCode(65 + groups.indexOf(e.supersetGroup));
    const members = w.entries.filter((x) => x.supersetGroup === e.supersetGroup);
    return {
      label: `${letter}${members.indexOf(e) + 1}`,
      partners: members.filter((x) => x !== e).map((x) => x.name),
    };
  });

  protected readonly unstarted = computed(() => this.workout()?.entries.filter((e) => e.sets.length === 0).length ?? 0);

  private queue: Promise<unknown> = Promise.resolve();

  async ngOnInit(): Promise<void> {
    try {
      const w = await this.api.get(this.id());
      this.workout.set(w);
      this.index.set(Math.min(w.currentEntry, Math.max(0, w.entries.length - 1)));
      this.prefill();
    } catch (err) {
      this.loadError.set(
        err instanceof HttpErrorResponse && err.status === 404
          ? "This workout doesn't exist, or it isn't yours."
          : "Couldn't load this workout.",
      );
    }
  }

  protected setsDone(e: FocusEntry): boolean {
    return e.sets.length > 0 && e.sets.length >= (e.plan.sets ?? 1);
  }

  protected plannedLabel(e: FocusEntry): string {
    if (e.plan.reps != null) return `${e.plan.reps} reps`;
    return e.dropset ? 'To failure' : 'Set';
  }

  /** Suggests the next set: planned reps, and the weight you used last (this workout, or last time). */
  private prefill(): void {
    const e = this.entry();
    this.extraSet.set(false);
    this.inputError.set(null);
    if (!e) return;
    const lastHere = e.sets.at(-1);
    this.draftReps.set(e.plan.reps ?? lastHere?.reps ?? null);
    this.prefilledKg = lastHere?.weightKg ?? e.last?.set.weightKg ?? e.plan.weightKg ?? null;
    this.draftKg.set(weightForForm(this.prefilledKg));
    this.draftMinutes.set(e.plan.durationMinutes ?? lastHere?.durationMinutes ?? null);
  }

  protected read(event: Event): number | null {
    const value = (event.target as HTMLInputElement).value;
    return value === '' ? null : Number(value);
  }

  protected logSet(): void {
    const e = this.entry();
    if (!e) return;

    let set: SetLog;
    if (this.timed()) {
      const min = this.draftMinutes();
      if (min == null || !(min > 0 && min <= 1440)) return this.inputError.set('Enter the minutes (more than 0).');
      set = { reps: null, weightKg: null, durationMinutes: min };
    } else {
      const reps = this.draftReps();
      const typed = this.draftKg();
      const max = Math.round(weightIn(1000));
      if (reps == null || !Number.isInteger(reps) || reps < 1 || reps > 500) return this.inputError.set('Enter reps (1–500).');
      if (typed != null && (typed < 0 || typed > max)) return this.inputError.set(`Weight must be between 0 and ${max} ${weightUnit()}.`);
      set = { reps, weightKg: typed == null ? null : weightFromForm(typed, this.prefilledKg), durationMinutes: null };
    }

    this.updateEntry(e, [...e.sets, set]);
    this.moveAfterSet();
    this.prefill();
    this.save();
  }

  protected removeSet(i: number): void {
    const e = this.entry();
    if (!e) return;
    this.updateEntry(e, e.sets.filter((_, n) => n !== i));
    this.prefill();
    this.save();
  }

  /** In a superset, go to the partner that is behind, so the exercises alternate. */
  private moveAfterSet(): void {
    const w = this.workout()!;
    const e = this.entry()!;
    if (e.supersetGroup == null) return;
    const members = w.entries.filter((x) => x.supersetGroup === e.supersetGroup);
    const start = members.indexOf(e);
    for (let step = 1; step < members.length; step++) {
      const candidate = members[(start + step) % members.length];
      if (candidate.sets.length < e.sets.length && candidate.sets.length < (candidate.plan.sets ?? Infinity)) {
        this.index.set(w.entries.indexOf(candidate));
        return;
      }
    }
  }

  private updateEntry(e: FocusEntry, sets: SetLog[]): void {
    this.workout.update((w) => w && { ...w, entries: w.entries.map((x) => (x.id === e.id ? { ...x, sets } : x)) });
  }

  protected go(i: number): void {
    this.index.set(i);
    this.overview.set(false);
    this.prefill();
    this.save();
    window.scrollTo?.({ top: 0 });
  }

  protected next(): void {
    if (this.isLast()) this.overview.set(true);
    else this.go(this.index() + 1);
  }

  protected previous(): void {
    if (this.overview()) this.overview.set(false);
    else if (this.index() > 0) this.go(this.index() - 1);
  }

  /** Saves the current state; saves run one after another, each with the latest state. */
  private save(): void {
    this.queue = this.queue.then(async () => {
      const w = this.workout();
      if (!w) return;
      this.saving.set(true);
      try {
        await this.api.save(w, this.index());
        this.saveError.set(null);
      } catch {
        this.saveError.set("Couldn't save. Your sets stay here and are saved with your next change.");
      } finally {
        this.saving.set(false);
      }
    });
  }

  protected async finish(): Promise<void> {
    const w = this.workout();
    if (!w) return;
    await this.queue;

    if (!w.inProgress) {
      await this.router.navigate(['/stats'], { queryParams: { date: w.date } });
      return;
    }
    if (w.entries.every((e) => e.sets.length === 0)) {
      this.saveError.set('Log at least one set before finishing, or discard the workout.');
      return;
    }
    const skipped = this.unstarted();
    if (skipped > 0) {
      const yes = await this.confirm.ask({
        icon: 'flag',
        title: 'Finish the workout?',
        message: `${skipped} exercise${skipped === 1 ? ' has' : 's have'} no sets and will be left out.`,
        confirmLabel: 'Finish',
        cancelLabel: 'Keep going',
      });
      if (!yes) return;
    }

    this.busy.set(true);
    try {
      const done = await this.api.finish(w.id);
      this.celebration.celebrate(done);
      await this.router.navigate(['/stats'], { queryParams: { date: done.date } });
    } catch {
      this.saveError.set("Couldn't finish the workout. Please try again.");
    } finally {
      this.busy.set(false);
    }
  }

  protected async discard(): Promise<void> {
    const w = this.workout();
    if (!w) return;
    const yes = await this.confirm.ask({
      icon: 'trash',
      title: w.inProgress ? 'Discard this workout?' : 'Delete this workout?',
      message: w.inProgress ? 'The sets you logged are deleted.' : "This can't be undone.",
      confirmLabel: w.inProgress ? 'Discard' : 'Delete',
      cancelLabel: w.inProgress ? 'Keep going' : 'Cancel',
      tone: 'danger',
    });
    if (!yes) return;
    this.busy.set(true);
    try {
      await this.queue;
      await this.api.discard(w.id);
      await this.router.navigateByUrl('/dashboard');
    } catch {
      this.saveError.set("Couldn't delete the workout. Please try again.");
    } finally {
      this.busy.set(false);
    }
  }
}
