import { Icon } from '../../shared/icon';
import { IconName } from '../../shared/icon';
import { DOCUMENT } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, ElementRef, OnDestroy, afterNextRender, computed, inject, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CHALLENGE_METRICS, challengeProgressText, monthName } from '../../challenges/challenge.models';
import { GOAL_METRICS, goalAmount, goalTitle } from '../../goals/goal.models';
import { addDays, localDate } from '../../mood/mood.models';
import { describeRecord } from '../../records/record.models';
import { formatMinutes, formatNumber } from '../../shared/format';
import { formatDistance } from '../../shared/units';
import { ChallengeImpact, GoalImpact, WorkoutDoneService, WorkoutImpact } from './workout-done.service';

/** How long "Good job!" has the screen to itself before the progress comes in. */
const CHEER_MS = 1300;
const CONFETTI = 22;

/** What a workout added to a goal: "1 day", "2 workouts", "5.25 km", "45 min". */
function goalGain(g: GoalImpact): string {
  const added = g.after - g.before;
  if (g.metric === 'DistanceKm') return formatDistance(added);
  if (g.metric === 'Minutes') return formatMinutes(added);
  const unit = { Days: added === 1 ? 'day' : 'days', Workouts: added === 1 ? 'workout' : 'workouts' }[g.metric];
  return `${formatNumber(added)} ${unit}`;
}

/** Monday of the week of a yyyy-MM-dd day. */
function mondayOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const weekday = (new Date(y, m - 1, d).getDay() + 6) % 7; // Monday 0 … Sunday 6
  return addDays(day, -weekday);
}

interface Bar {
  key: string;
  icon: IconName;
  title: string;
  /** "3 of 4 days this week" */
  amount: string;
  /** "+1 day" */
  gain: string;
  before: number;
  after: number;
  /** The goal reached or challenge completed with this workout, in words; null otherwise. */
  win: string | null;
}

/**
 * "Good job!" after logging or finishing a workout: a checkmark and a burst of confetti, then what the workout did:
 * new records, and the weekly goals and monthly challenge it moved, filling up from before to after.
 */
@Component({
  selector: 'app-workout-done',
  imports: [Icon, RouterLink],
  templateUrl: './workout-done.html',
  styleUrl: './workout-done.scss',
})
export class WorkoutDone implements OnDestroy {
  /** After it is closed (Done, Esc or a link). */
  readonly closed = output<void>();

  private readonly done = inject(WorkoutDoneService);
  private readonly document = inject(DOCUMENT);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly workout = this.done.current;
  protected readonly describe = describeRecord;

  private readonly today = localDate();
  protected readonly impact = httpResource<WorkoutImpact>(() => {
    const id = this.workout()?.id;
    return id ? `/api/workouts/${id}/impact?today=${this.today}` : undefined;
  });

  /** "cheer" first, then "progress". Straight to "progress" when animations are reduced. */
  private readonly calm =
    this.document.documentElement.dataset['motion'] === 'reduced' ||
    (this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  protected readonly phase = signal<'cheer' | 'progress'>(this.calm ? 'progress' : 'cheer');
  /** Bars start at "before" and grow to "after" once shown. */
  protected readonly filled = signal(this.calm);
  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  protected readonly confetti = Array.from({ length: CONFETTI }, (_, i) => ({
    angle: (360 / CONFETTI) * i + (i % 3) * 7,
    distance: 6 + (i % 4) * 1.6, // rem
    delay: (i % 5) * 40, // ms
    color: i % 4,
    round: i % 3 === 0,
  }));

  protected readonly bars = computed<Bar[]>(() => {
    const impact = this.impact.value();
    if (!impact) return [];
    const thisWeek = mondayOf(this.today);
    return [
      ...impact.goals.map((g) => this.goalBar(g, g.weekStart === thisWeek)),
      ...(impact.challenge ? [this.challengeBar(impact.challenge)] : []),
    ];
  });

  /** True once there is nothing more to wait for and the workout moved no goal, challenge or record. */
  protected readonly nothingMoved = computed(
    () => !this.impact.isLoading() && this.bars().length === 0 && (this.workout()?.records.length ?? 0) === 0,
  );

  constructor() {
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (!dialog.open) dialog.showModal();
      if (!this.calm) {
        this.timers.push(
          setTimeout(() => {
            this.phase.set('progress');
            // One frame at "before" first, so the bars visibly grow.
            this.timers.push(setTimeout(() => this.filled.set(true), 120));
          }, CHEER_MS),
        );
      }
    });
  }

  ngOnDestroy(): void {
    this.timers.forEach(clearTimeout);
  }

  protected percent(value: number, target: number): number {
    return target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
  }

  /** Done, Esc, the backdrop or a link: the dialog closes and the celebration is over. */
  protected close(): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) dialog.close();
    else this.finish();
  }

  /** The dialog's close event (also after Esc). */
  protected finish(): void {
    this.done.dismiss();
    this.closed.emit();
  }

  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }

  private goalBar(g: GoalImpact, thisWeek: boolean): Bar {
    const info = GOAL_METRICS[g.metric];
    const weeks = g.streak === 1 ? '' : ` · ${g.streak} weeks in a row`;
    return {
      key: g.goalId,
      icon: info.icon,
      title: goalTitle(g),
      amount: `${goalAmount(g, { value: g.after })} ${thisWeek ? 'this week' : 'that week'}`,
      gain: `+${goalGain(g)}`,
      before: this.percent(g.before, g.target),
      after: this.percent(g.after, g.target),
      win: g.justReached ? `Goal reached${thisWeek ? ' this week' : ''}!${weeks}` : null,
    };
  }

  private challengeBar(c: ChallengeImpact): Bar {
    const info = CHALLENGE_METRICS[c.metric];
    const month = monthName(c.month);
    return {
      key: 'challenge',
      icon: info.icon,
      title: `${month} challenge · ${info.verb}`,
      amount: challengeProgressText({ metric: c.metric, value: c.after, target: c.target }),
      gain: `+${info.number(c.after - c.before, c.target)} ${info.unit(c.after - c.before)}`,
      before: this.percent(c.before, c.target),
      after: this.percent(c.after, c.target),
      win: c.justCompleted ? `${month} challenge complete!` : null,
    };
  }
}
