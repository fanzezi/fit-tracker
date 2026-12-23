import { Icon } from '../../shared/icon';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { localDate } from '../../mood/mood.models';
import { describeValues, formatNumber } from '../../shared/format';
import { formatWeight } from '../../shared/units';
import { ExerciseProgress } from '../../workouts/workout.models';
import { historyLink } from '../../exercises/exercise.models';
import { daysAgo } from '../calendar';

/** How many exercises show; the rest are on the Exercises page. */
const SHORT = 6;

/** Dashboard card: per exercise, what you did last time and your best. The ones you do most come first. */
@Component({
  selector: 'app-exercise-progress',
  imports: [Icon, RouterLink],
  template: `
    <section class="card" aria-labelledby="progress-title">
      <div class="head">
        <h2 id="progress-title">Exercise progress</h2>
        <a routerLink="/records"><app-icon name="trophy" /> Records ›</a>
      </div>
      @if (rows().length > 0) {
        <ul id="progress-list">
          @for (row of visible(); track row.name) {
            <li>
              <a [routerLink]="link(row.name)">
                <span class="name">{{ row.name }}</span>
                <span class="result">{{ row.result }}</span>
                <span class="sub">{{ row.when }}</span>
                @if (row.best) {
                  <span class="sub best">{{ row.best }}</span>
                }
              </a>
            </li>
          }
        </ul>
        @if (rows().length > short) {
          <a class="btn all" routerLink="/exercises">All {{ rows().length }} exercises ›</a>
        }
      } @else {
        <p>Exercises you log show up here with your last and best numbers.</p>
      }
    </section>
  `,
  styleUrl: './exercise-progress.scss',
})
export class ExerciseProgressCard {
  readonly exercises = input.required<ExerciseProgress[]>();

  protected readonly short = SHORT;
  private readonly today = localDate();

  protected readonly rows = computed(() =>
    // The API lists the latest first; sorting is stable, so that stays the order within the same count.
    [...this.exercises()].sort((a, b) => b.timesLogged - a.timesLogged).map((e) => this.toRow(e)),
  );
  protected readonly visible = computed(() => this.rows().slice(0, SHORT));
  protected readonly link = historyLink;

  /** Best and total only say something new once an exercise was done more than once. */
  private toRow(e: ExerciseProgress) {
    const ago = daysAgo(e.lastDate, this.today);
    const repeated = e.timesLogged > 1;
    const best: string[] = [];
    if (repeated && e.bestWeightKg) best.push(`Best ${formatWeight(e.bestWeightKg)}`);
    if (repeated && e.totalVolumeKg > 0) best.push(`${formatWeight(e.totalVolumeKg)} in total`);

    return {
      name: e.name,
      when: repeated ? `${ago} · ${e.timesLogged} times` : ago,
      result:
        describeValues({
          sets: e.lastSets,
          reps: e.lastReps,
          weightKg: e.lastWeightKg,
          distanceKm: e.lastDistanceKm,
          durationMinutes: e.lastDurationMinutes,
        }) || '—',
      best: best.join(' · '),
    };
  }
}
