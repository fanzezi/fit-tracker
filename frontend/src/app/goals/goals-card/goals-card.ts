import { httpResource } from '@angular/common/http';
import { Component, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { reloadAfterImport } from '../../garmin/garmin-sync.service';
import { localDate } from '../../mood/mood.models';
import { GoalProgress } from '../goal-progress/goal-progress';
import { Goal } from '../goal.models';

/** Dashboard card: how the running goals are going this week. */
@Component({
  selector: 'app-goals-card',
  imports: [RouterLink, GoalProgress],
  template: `
    @if (goals.error()) {
      <section class="card"><p class="muted">Couldn't load your goals.</p></section>
    } @else if (goals.hasValue()) {
      <section class="card" aria-labelledby="goals-title">
        <div class="head">
          <h2 id="goals-title">Weekly goals</h2>
          @if (running().length > 0) {
            <span class="muted">{{ reached() }} of {{ running().length }} reached</span>
            <a routerLink="/goals">All goals ›</a>
          }
        </div>
        @if (running().length > 0) {
          <div class="list">
            @for (goal of running(); track goal.id) {
              <app-goal-progress [goal]="goal" />
            }
          </div>
        } @else {
          <div class="empty">
            <p class="muted">Pick something to aim for each week, like training 4 days or running 15 km.</p>
            <a class="btn" routerLink="/goals">Set a goal</a>
          </div>
        }
      </section>
    }
  `,
  styles: `
    .card { display: grid; gap: 1rem; padding: 1.1rem 1.25rem; }
    .head { display: flex; align-items: baseline; gap: 0.75rem; }
    h2 { margin: 0; font-size: 1.1rem; font-weight: 700; }
    .head a { margin-left: auto; font-size: 0.9rem; font-weight: 600; text-decoration: none; }
    .muted { margin: 0; color: var(--muted); font-size: 0.9rem; }
    .list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(18rem, 100%), 1fr)); gap: 1.25rem 2rem; }
    .empty { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem 1rem; }
  `,
})
export class GoalsCard {
  protected readonly goals = httpResource<Goal[]>(() => `/api/goals?today=${localDate()}`);
  protected readonly running = computed(() => (this.goals.value() ?? []).filter((g) => !g.ended));
  protected readonly reached = computed(() => this.running().filter((g) => g.status.current?.reached).length);

  constructor() {
    reloadAfterImport(this.goals);
  }
}
