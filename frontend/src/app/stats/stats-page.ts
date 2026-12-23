import { MoodFace } from '../mood/mood-face';
import { Icon } from '../shared/icon';
import { httpResource } from '@angular/common/http';
import { Component, computed, effect, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { YearMonth, monthGrid, monthOf, shiftMonth } from '../dashboard/calendar';
import { ExerciseProgressCard } from '../dashboard/exercise-progress/exercise-progress';
import { MoodEntry, localDate, moodFor } from '../mood/mood.models';
import { ROUTINE_TYPES } from '../routines/routine.models';
import { formatCompact, formatNumber } from '../shared/format';
import { distanceIn, distanceUnit, formatDistance, formatWeight, weightIn, weightUnit } from '../shared/units';
import { Stats, TYPE_COLORS, WorkoutSummary } from '../workouts/workout.models';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
const DAY_LONG = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const DAY_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

function toDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/**
 * Everything logged, looked back on: all-time totals, a month calendar of workouts (and moods),
 * workouts per week, the mix of types, and per-exercise progress. The home page keeps to what's next.
 */
@Component({
  selector: 'app-stats-page',
  imports: [MoodFace, Icon, RouterLink, ExerciseProgressCard],
  templateUrl: './stats-page.html',
  styleUrl: './stats-page.scss',
})
export class StatsPage {
  /** ?date=YYYY-MM-DD opens the calendar on that day (used after logging a workout). */
  readonly date = input<string>();

  protected readonly today = localDate();
  protected readonly weekdays = WEEKDAYS;
  protected readonly types = ROUTINE_TYPES;
  protected readonly colors = TYPE_COLORS;
  protected readonly compact = formatCompact;
  protected readonly weightIn = weightIn;
  protected readonly distanceIn = distanceIn;
  protected readonly weightUnit = weightUnit;
  protected readonly distanceUnit = distanceUnit;
  protected readonly shortDay = (iso: string) => DAY_SHORT.format(toDate(iso));

  protected readonly stats = httpResource<Stats>(() => `/api/stats?today=${this.today}`);

  // ---- Calendar ----

  /** The day whose workouts are listed under the calendar. */
  protected readonly selected = linkedSignal(() => this.validDate(this.date()) ?? this.today);
  protected readonly month = signal<YearMonth>(monthOf(this.today));

  constructor() {
    // Opening with ?date=… shows that month.
    effect(() => this.month.set(monthOf(this.selected())));
  }

  protected readonly grid = computed(() => monthGrid(this.month()));
  protected readonly monthLabel = computed(() => MONTH.format(new Date(this.month().year, this.month().month - 1, 1)));
  protected readonly isCurrentMonth = computed(() => {
    const now = monthOf(this.today);
    return this.month().year === now.year && this.month().month === now.month;
  });

  private readonly range = computed(() => {
    const days = this.grid();
    return `from=${days[0].date}&to=${days[days.length - 1].date}`;
  });

  protected readonly workouts = httpResource<WorkoutSummary[]>(() => `/api/workouts?${this.range()}`);
  protected readonly moods = httpResource<MoodEntry[]>(() => `/api/mood?${this.range()}`);

  protected readonly workoutsByDay = computed(() => {
    const map = new Map<string, WorkoutSummary[]>();
    // The API lists newest first; show a day's workouts in the order they were done.
    for (const w of [...(this.workouts.value() ?? [])].reverse()) {
      map.set(w.date, [...(map.get(w.date) ?? []), w]);
    }
    return map;
  });

  protected readonly moodByDay = computed(
    () => new Map((this.moods.value() ?? []).map((m) => [m.date, moodFor(m.score)])),
  );

  protected readonly selectedWorkouts = computed(() => this.workoutsByDay().get(this.selected()) ?? []);
  protected readonly selectedLabel = computed(() => DAY_LONG.format(toDate(this.selected())));

  protected changeMonth(delta: number): void {
    this.month.update((m) => shiftMonth(m, delta));
  }

  protected goToToday(): void {
    this.selected.set(this.today);
    this.month.set(monthOf(this.today));
  }

  protected select(date: string): void {
    this.selected.set(date);
    const m = monthOf(date);
    if (m.month !== this.month().month || m.year !== this.month().year) this.month.set(m);
  }

  protected dayLabel(date: string): string {
    const count = this.workoutsByDay().get(date)?.length ?? 0;
    const mood = this.moodByDay().get(date);
    const parts = [DAY_LONG.format(toDate(date))];
    parts.push(count === 0 ? 'no workouts' : count === 1 ? '1 workout' : `${count} workouts`);
    if (mood) parts.push(`mood ${mood.label}`);
    return parts.join(', ');
  }

  private validDate(value: string | undefined): string | null {
    return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(toDate(value).getTime()) ? value : null;
  }

  // ---- Weekly chart ----

  protected readonly showWeeklyTable = signal(false);
  protected readonly hoveredWeek = signal<number | null>(null);

  protected readonly weekly = computed(() => {
    const weeks = this.stats.value()?.weekly ?? [];
    const max = Math.max(...weeks.map((w) => w.count), 0);
    // A round axis top: at least 4, then the next even number.
    const top = Math.max(4, Math.ceil(max / 2) * 2);
    return {
      top,
      ticks: [top, top / 2, 0],
      bars: weeks.map((w) => ({
        ...w,
        label: this.shortDay(w.weekStart),
        heightPct: (w.count / top) * 100,
      })),
    };
  });

  // ---- Types ----

  protected readonly typeMix = computed(() => {
    const byType = this.stats.value()?.byType ?? [];
    const max = Math.max(...byType.map((t) => t.count), 1);
    return byType.map((t) => ({ ...t, widthPct: (t.count / max) * 100 }));
  });

  protected summaryLine(w: WorkoutSummary): string {
    const parts = [w.exerciseCount === 1 ? '1 exercise' : `${w.exerciseCount} exercises`];
    if (w.volumeKg > 0) parts.push(`${formatWeight(w.volumeKg)} lifted`);
    if (w.distanceKm > 0) parts.push(formatDistance(w.distanceKm));
    if (w.durationMinutes > 0) parts.push(`${formatNumber(w.durationMinutes)} min`);
    return parts.join(' · ');
  }
}
