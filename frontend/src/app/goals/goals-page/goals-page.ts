import { Icon } from '../../shared/icon';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { HttpClient, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AchievementService } from '../../achievements/achievement.service';
import { localDate } from '../../mood/mood.models';
import { ROUTINE_TYPES, RoutineType } from '../../routines/routine.models';
import { DecimalInput } from '../../shared/decimal-input';
import { serverErrorMap } from '../../shared/server-errors';
import { GoalProgress } from '../goal-progress/goal-progress';
import { GOAL_METRICS, GOAL_METRIC_LIST, Goal, GoalMetric, SaveGoalRequest, goalMetricInfo, goalTitle, typesFor } from '../goal.models';
import { distanceForForm, distanceFromForm } from '../../shared/units';

/** Your weekly goals: add, change and remove them, and look back at ended ones. */
@Component({
  selector: 'app-goals-page',
  imports: [Icon, ReactiveFormsModule, GoalProgress, DecimalInput],
  templateUrl: './goals-page.html',
  styleUrl: './goals-page.scss',
})
export class GoalsPage {
  private readonly confirm = inject(ConfirmService);
  private readonly http = inject(HttpClient);
  private readonly achievements = inject(AchievementService);

  protected readonly today = localDate();
  protected readonly metrics = GOAL_METRIC_LIST;
  protected readonly types = ROUTINE_TYPES;

  protected readonly goals = httpResource<Goal[]>(() => `/api/goals?today=${this.today}`);
  /** Running goals, then ended ones; an empty group is left out. */
  protected readonly groups = computed(() => {
    const all = this.goals.value() ?? [];
    return [
      { title: null, goals: all.filter((g) => !g.ended) },
      { title: 'Ended', goals: all.filter((g) => g.ended) },
    ].filter((group) => group.goals.length > 0);
  });
  protected readonly noneRunning = computed(() => (this.goals.value() ?? []).every((g) => g.ended));

  /** "new", the id of the goal being changed, or null when the form is closed. */
  protected readonly editing = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly message = signal<string | null>(null);

  protected readonly form = new FormGroup({
    metric: new FormControl<GoalMetric>('Days', { nonNullable: true }),
    type: new FormControl<RoutineType | ''>('', { nonNullable: true }),
    target: new FormControl<number | null>(GOAL_METRICS.Days.suggested),
    endDate: new FormControl('', { nonNullable: true }),
  });
  private readonly draft = toSignal(this.form.valueChanges, { initialValue: this.form.value });

  protected readonly metric = computed(() => goalMetricInfo(this.draft().metric ?? 'Days'));
  /** The stored km of the goal being edited, kept as is when the number isn't changed. */
  private editingTarget: number | null = null;
  /** Distance targets are typed in km or miles; the API takes km. */
  private targetForApi(metric: GoalMetric, typed: number): number {
    return metric === 'DistanceKm' ? distanceFromForm(typed, this.editingTarget) : typed;
  }
  protected readonly typeOptions = computed(() => typesFor(this.metric().value));
  /** The goal in words while you fill in the form. */
  protected readonly preview = computed(() => {
    const { type, target } = this.draft();
    return target && target > 0
      ? goalTitle({ metric: this.metric().value, type: type || null, target: this.targetForApi(this.metric().value, target) })
      : '';
  });

  protected add(): void {
    this.editingTarget = null;
    this.form.reset({ metric: 'Days', type: '', target: GOAL_METRICS.Days.suggested, endDate: '' });
    this.open('new');
  }

  protected edit(goal: Goal): void {
    this.editingTarget = goal.metric === 'DistanceKm' ? goal.target : null;
    const target = goal.metric === 'DistanceKm' ? distanceForForm(goal.target) : goal.target;
    this.form.reset({ metric: goal.metric, type: goal.type ?? '', target, endDate: goal.endDate ?? '' });
    this.open(goal.id);
    window.scrollTo({ top: 0, behavior: 'smooth' }); // the form is above the list
  }

  protected close(): void {
    this.editing.set(null);
  }

  /** Another metric means another unit: start from a sensible number, and drop a type that can't apply. */
  protected chooseMetric(metric: GoalMetric): void {
    if (metric === this.form.controls.metric.value) return;
    const type = this.form.controls.type.value;
    this.form.patchValue({
      metric,
      target: goalMetricInfo(metric).suggested,
      type: type && typesFor(metric).includes(type) ? type : '',
    });
    this.errors.set({});
  }

  protected async save(): Promise<void> {
    if (this.saving()) return;
    const { metric, type, target, endDate } = this.form.getRawValue();
    if (target === null || Number.isNaN(target)) {
      this.errors.set({ target: 'Enter a number.' });
      return;
    }

    const body: SaveGoalRequest = {
      metric,
      type: type || null,
      target: this.targetForApi(metric, target),
      endDate: endDate || null,
    };
    const id = this.editing();
    this.errors.set({});
    await this.run('save', () =>
      firstValueFrom(
        id === 'new'
          ? this.http.post(`/api/goals?today=${this.today}`, body)
          : this.http.put(`/api/goals/${id}?today=${this.today}`, body),
      ),
    );
    // A new goal can already be reached this week.
    void this.achievements.check();
  }

  protected async remove(goal: Goal): Promise<void> {
    const yes = await this.confirm.ask({
      icon: 'target',
      title: 'Delete this goal?',
      message: `"${goalTitle(goal)}" and its streak go away. Your workouts stay.`,
      confirmLabel: 'Delete goal',
      tone: 'danger',
    });
    if (!yes) return;
    await this.run('delete', () => firstValueFrom(this.http.delete(`/api/goals/${goal.id}`)));
  }

  private open(id: string): void {
    this.errors.set({});
    this.message.set(null);
    this.editing.set(id);
  }

  private async run(what: 'save' | 'delete', action: () => Promise<unknown>): Promise<void> {
    this.saving.set(true);
    this.message.set(null);
    try {
      await action();
      this.editing.set(null);
      this.goals.reload();
    } catch (err) {
      const errors = serverErrorMap(err);
      if (errors) this.errors.set(errors);
      else this.message.set(`Couldn't ${what} the goal. Please try again.`);
    } finally {
      this.saving.set(false);
    }
  }
}
