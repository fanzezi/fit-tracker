import { Icon } from '../../shared/icon';
import { formatDistance } from '../../shared/units';
import { Component, computed, input } from '@angular/core';
import { ROUTINE_TYPES } from '../../routines/routine.models';
import { formatNumber, formatShortDate } from '../../shared/format';
import { GOAL_METRICS, Goal, GoalWeek, goalAmount, goalTitle } from '../goal.models';

/** One goal: title, this week's bar, and the streak. Used on the Goals page and the dashboard. */
@Component({
  selector: 'app-goal-progress',
  imports: [Icon],
  template: `
    @let g = goal();
    <div class="head">
      <span class="icon" aria-hidden="true"><app-icon [name]="icon()" /></span>
      <div class="title">
        <strong>{{ title() }}</strong>
        <span class="muted">{{ subtitle() }}</span>
      </div>
      @if (g.status.streak > 0 && !g.ended) {
        <span class="streak" [title]="'Best: ' + weeks(g.status.bestStreak)">
          <app-icon name="flame" /> {{ weeks(g.status.streak) }}<span class="visually-hidden"> in a row</span>
        </span>
      }
    </div>

    @if (g.status.current; as week) {
      <div
        class="bar"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        [attr.aria-valuenow]="percent()"
        [attr.aria-valuetext]="amount() + ' this week'"
        [attr.aria-label]="title()"
      >
        <span class="fill" [class.reached]="week.reached" [style.width.%]="percent()"></span>
      </div>
      <div class="foot">
        <span>{{ amount() }}</span>
        <span [class.done]="week.reached">{{ week.reached ? '✓ Reached this week' : left() }}</span>
      </div>
    }

    @if (history() && g.status.recent.length > 0) {
      <ul class="weeks" aria-label="Latest weeks, oldest first">
        @for (week of g.status.recent; track week.weekStart) {
          <li [class.reached]="week.reached" [class.running]="isRunning(week)" [title]="weekLabel(week)">
            <span aria-hidden="true">{{ week.reached ? '✓' : isRunning(week) ? '·' : '–' }}</span>
            <span class="visually-hidden">{{ weekLabel(week) }}</span>
          </li>
        }
        @if (g.status.weeksCounted > 0) {
          <li class="summary">{{ g.status.weeksReached }} of {{ weeks(g.status.weeksCounted) }} reached</li>
        }
      </ul>
    }
  `,
  styleUrl: './goal-progress.scss',
})
export class GoalProgress {
  readonly goal = input.required<Goal>();
  /** Also show a mark for each of the latest weeks. */
  readonly history = input(false);

  protected readonly title = computed(() => goalTitle(this.goal()));
  protected readonly icon = computed(() => {
    const { type, metric } = this.goal();
    return type ? ROUTINE_TYPES[type].icon : GOAL_METRICS[metric].icon;
  });

  protected readonly subtitle = computed(() => {
    const { endDate, ended, startDate } = this.goal();
    if (ended) return `${formatShortDate(startDate)} – ${formatShortDate(endDate!)}`;
    return endDate ? `Until ${formatShortDate(endDate)}` : `Since ${formatShortDate(startDate)}`;
  });

  protected readonly amount = computed(() => {
    const goal = this.goal();
    return goal.status.current ? goalAmount(goal, goal.status.current) : '';
  });

  /** Rounded down, so the bar is only full when the goal is reached. */
  protected readonly percent = computed(() => {
    const { status, target } = this.goal();
    return Math.min(100, Math.floor(((status.current?.value ?? 0) / target) * 100));
  });

  protected readonly left = computed(() => {
    const { status, target, metric } = this.goal();
    const rest = Math.round((target - (status.current?.value ?? 0)) * 100) / 100;
    if (metric === 'DistanceKm') return `${formatDistance(rest)} to go`;
    const unit = { DistanceKm: '', Minutes: ' min', Days: '', Workouts: '' }[metric];
    return `${formatNumber(rest)}${unit} to go`;
  });

  protected weeks(count: number): string {
    return count === 1 ? '1 week' : `${count} weeks`;
  }

  /** This week, and not reached yet: neither a hit nor a miss. */
  protected isRunning(week: GoalWeek): boolean {
    return !week.reached && week.weekStart === this.goal().status.current?.weekStart;
  }

  protected weekLabel(week: GoalWeek): string {
    const state = week.reached ? 'reached' : this.isRunning(week) ? 'still running' : 'not reached';
    return `Week of ${formatShortDate(week.weekStart)}: ${goalAmount(this.goal(), week)}, ${state}`;
  }
}
