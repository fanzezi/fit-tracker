import { Icon } from '../shared/icon';
import { httpResource } from '@angular/common/http';
import { Component, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { historyLink } from '../exercises/exercise.models';
import { localDate } from '../mood/mood.models';
import { ROUTINE_TYPES, RoutineType } from '../routines/routine.models';
import { formatCompact, formatNumber, formatShortDate } from '../shared/format';
import { distanceIn, distanceUnit, weightIn, weightUnit } from '../shared/units';

export interface LifetimeStats {
  totalWorkouts: number;
  activeDays: number;
  firstWorkout: string | null;
  totalMinutes: number;
  totalDistanceKm: number;
  totalVolumeKg: number;
  totalSets: number;
  longestStreakDays: number;
  currentStreakDays: number;
  favouriteType: RoutineType | null;
  favouriteExercise: { name: string; timesLogged: number } | null;
}

/** All-time numbers and favourites for the profile page. */
@Component({
  selector: 'app-lifetime-stats',
  imports: [Icon, RouterLink],
  template: `
    <section class="card stats-card" aria-labelledby="stats-title">
      <div class="head">
        <h2 id="stats-title">Your training</h2>
        @if (stats.value()?.firstWorkout; as first) {
          <span class="muted">since {{ date(first) }}</span>
        }
      </div>

      @if (stats.error()) {
        <p class="alert">Couldn't load your stats.</p>
      } @else if (stats.value(); as s) {
        @if (s.totalWorkouts === 0) {
          <p class="empty">Log your first workout to start collecting stats.</p>
        } @else {
          <dl class="tiles">
            @for (t of tiles(); track t.label) {
              <div class="tile">
                <dt>{{ t.label }}</dt>
                <dd>{{ t.value }}@if (t.unit) {<small> {{ t.unit }}</small>}</dd>
              </div>
            }
          </dl>

          @if (s.favouriteType || s.favouriteExercise) {
            <p class="favourites">
              @if (s.favouriteType; as type) {
                <span>Favourite type: <strong><app-icon [name]="types[type].icon" /> {{ types[type].label }}</strong></span>
              }
              @if (s.favouriteExercise; as ex) {
                <span>Most logged: <a [routerLink]="link(ex.name)"><strong>{{ ex.name }}</strong></a> ({{ ex.timesLogged }} times)</span>
              }
            </p>
          }
        }
      } @else {
        <p class="empty">Loading…</p>
      }
    </section>
  `,
  styles: `
    .stats-card { display: grid; gap: 1rem; padding: 1.25rem; }
    .head { display: flex; align-items: baseline; gap: 0.6rem; flex-wrap: wrap; }
    h2 { margin: 0; font-size: 1.1rem; }
    .muted { color: var(--muted); font-size: 0.85rem; font-weight: 500; }
    .empty { color: var(--muted); margin: 0; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(8.5rem, 100%), 1fr)); gap: 0.6rem; margin: 0; }
    .tile { display: grid; gap: 0.15rem; padding: 0.75rem 0.85rem; border-radius: var(--radius-sm); background: var(--surface-2); }
    dt { color: var(--muted); font-size: 0.8rem; }
    dd { margin: 0; font-size: 1.35rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    dd small { font-size: 0.8rem; font-weight: 600; color: var(--muted); }
    .favourites { display: flex; flex-wrap: wrap; gap: 0.4rem 1.5rem; margin: 0; font-size: 0.9rem; color: var(--muted);
      strong { color: var(--text); }
      a { color: inherit; text-decoration: none; } a:hover strong { text-decoration: underline; } }
  `,
})
export class LifetimeStatsCard {
  protected readonly stats = httpResource<LifetimeStats>(() => `/api/profile/stats?today=${localDate()}`);

  protected readonly types = ROUTINE_TYPES;
  protected readonly link = historyLink;
  protected readonly date = (iso: string) => formatShortDate(iso);

  protected readonly tiles = computed(() => {
    const s = this.stats.value();
    if (!s) return [];
    const hours = s.totalMinutes / 60;
    return [
      { label: 'Workouts', value: formatNumber(s.totalWorkouts), unit: '' },
      { label: 'Active days', value: formatNumber(s.activeDays), unit: '' },
      { label: 'Current streak', value: formatNumber(s.currentStreakDays), unit: s.currentStreakDays === 1 ? 'day' : 'days' },
      { label: 'Longest streak', value: formatNumber(s.longestStreakDays), unit: s.longestStreakDays === 1 ? 'day' : 'days' },
      { label: 'Weight lifted', value: formatCompact(Math.round(weightIn(s.totalVolumeKg))), unit: weightUnit() },
      { label: 'Distance', value: formatCompact(distanceIn(s.totalDistanceKm)), unit: distanceUnit() },
      { label: 'Time timed', value: hours >= 1 ? formatNumber(Math.round(hours * 10) / 10) : formatNumber(s.totalMinutes), unit: hours >= 1 ? 'h' : 'min' },
      { label: 'Sets', value: formatCompact(s.totalSets), unit: '' },
    ];
  });
}
