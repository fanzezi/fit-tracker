import { Icon } from '../shared/icon';
import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ChallengeCard } from '../challenges/challenge-card';
import { reloadAfterImport } from '../garmin/garmin-sync.service';
import { AuthService } from '../core/auth.service';
import { GoalsCard } from '../goals/goals-card/goals-card';
import { localDate } from '../mood/mood.models';
import { ActiveProgram, dayTitle } from '../programs/program.models';
import { describeRecord } from '../records/record.models';
import { ROUTINE_TYPES } from '../routines/routine.models';
import { describeValues } from '../shared/format';
import { FocusService } from '../workouts/focus.service';
import { OngoingWorkout, Stats, TYPE_COLORS, WorkoutDetail } from '../workouts/workout.models';
import { daysAgo } from './calendar';

const DAY_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

function toDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Night is 18:00 to 06:00. */
export const isNight = (hour: number) => hour >= 18 || hour < 6;

/**
 * Home: what's next and what keeps you going. The workout in progress or the next program day, this week,
 * the monthly challenge, goals and the last workout. Looking back (totals, calendar, charts) is on the Stats page.
 */
@Component({
  selector: 'app-dashboard',
  imports: [Icon, RouterLink, ChallengeCard, GoalsCard],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class DashboardPage {
  protected readonly today = localDate();
  protected readonly types = ROUTINE_TYPES;
  protected readonly colors = TYPE_COLORS;
  protected readonly describe = describeValues;
  protected readonly ago = (iso: string) => daysAgo(iso, this.today);
  protected readonly shortDay = (iso: string) => DAY_SHORT.format(toDate(iso));
  /** Exercises of the last workout shown here; the rest are a click away. */
  protected readonly lastShown = 4;

  private readonly auth = inject(AuthService);

  protected readonly firstName = computed(() => this.auth.user()?.displayName.split(' ')[0] ?? 'there');
  protected readonly greeting = computed(() => {
    const hour = new Date().getHours();
    return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  });
  /** A moon on the banner from 18:00 to 06:00, the sun the rest of the day. */
  protected readonly night = isNight(new Date().getHours());

  /** Weekly ring: days with at least one workout since Monday, out of 7. */
  protected readonly ring = computed(() => {
    const days = this.stats.value()?.activeDaysThisWeek ?? 0;
    const circumference = 2 * Math.PI * 84;
    const verdict = days === 0 ? 'Fresh week' : days <= 2 ? 'Good start' : days <= 4 ? 'On track' : 'Excellent';
    return { days, circumference, dash: (Math.min(days, 7) / 7) * circumference, verdict };
  });

  /** A focus-mode workout that isn't finished yet; null (204) when none. */
  protected readonly ongoing = httpResource<OngoingWorkout | null>(() => '/api/workouts/live');
  private readonly focus = inject(FocusService);
  protected readonly starting = signal(false);

  protected async startDay(dayId: string): Promise<void> {
    this.starting.set(true);
    try {
      await this.focus.startAndOpen({ programDayId: dayId });
    } finally {
      this.starting.set(false);
    }
  }

  /** The program you follow; null (204) when none. */
  protected readonly program = httpResource<ActiveProgram | null>(() => '/api/programs/active');
  protected readonly dayTitle = dayTitle;

  protected readonly stats = httpResource<Stats>(() => `/api/stats?today=${this.today}`);
  private readonly fresh = reloadAfterImport(this.stats);

  /** Full details of the latest workout, to show what was done. */
  protected readonly lastWorkout = httpResource<WorkoutDetail>(() => {
    const id = this.stats.value()?.lastWorkout?.id;
    return id ? `/api/workouts/${id}` : undefined;
  });

  /** Per exercise of the last workout (lower-case name): the records it set, in words. */
  protected readonly lastRecords = computed(() => {
    const map = new Map<string, string>();
    for (const r of this.lastWorkout.value()?.records ?? []) {
      const key = r.exercise.trim().toLowerCase();
      map.set(key, [map.get(key), describeRecord(r)].filter(Boolean).join(', '));
    }
    return map;
  });
}
