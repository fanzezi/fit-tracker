import { Icon } from '../../shared/icon';
import { httpResource } from '@angular/common/http';
import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { daysAgo } from '../../dashboard/calendar';
import { localDate } from '../../mood/mood.models';
import { ROUTINE_TYPES } from '../../routines/routine.models';
import { ExerciseSummary, historyLink } from '../exercise.models';

/** Every exercise you've logged; each opens its history. */
@Component({
  selector: 'app-exercise-list',
  imports: [Icon, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>Exercises</h1>
        <p class="sub">Everything you've logged. Pick one to see its history.</p>
      </div>
    </div>

    @if (exercises.error()) {
      <p class="alert" role="alert">Couldn't load your exercises. Try reloading the page.</p>
    } @else if (exercises.hasValue()) {
      @if (exercises.value().length === 0) {
        <section class="card empty">
          <app-icon name="trend-up" />
          <h2>Nothing logged yet</h2>
          <p class="sub">Exercises from the workouts you log show up here, each with its own history.</p>
          <a class="btn primary" routerLink="/workouts/new">Log a workout</a>
        </section>
      } @else {
        <div class="toolbar">
          <span class="sub">{{ shown().length }} of {{ exercises.value().length }}</span>
          <div class="field">
            <label class="visually-hidden" for="exercise-search">Find an exercise</label>
            <input id="exercise-search" type="search" placeholder="Find an exercise" [value]="query()" (input)="query.set($any($event.target).value)" />
          </div>
        </div>
        <ul class="card list">
          @for (e of shown(); track e.name) {
            <li>
              <a [routerLink]="link(e.name)">
                <span class="icon" aria-hidden="true"><app-icon [name]="types[e.type].icon" /></span>
                <span class="text">
                  <strong>{{ e.name }}</strong>
                  <span class="sub">{{ e.timesLogged === 1 ? 'Once' : e.timesLogged + ' times' }} · last time {{ ago(e.lastDate).toLowerCase() }}</span>
                </span>
                <span class="chevron" aria-hidden="true">›</span>
              </a>
            </li>
          } @empty {
            <li class="none">No exercise matches “{{ query() }}”.</li>
          }
        </ul>
      }
    } @else {
      <p class="sub">Loading…</p>
    }
  `,
  styles: `
    :host { display: block; max-width: 48rem; margin: 0 auto; }
    .sub { margin: 0.2rem 0 0; color: var(--muted); font-size: 0.9rem; }
    .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 0.75rem; }
    .toolbar input { width: min(16rem, 60vw); padding: 0.5rem 0.8rem; }
    .list { margin: 0; padding: 0.25rem 0; list-style: none; }
    .list li + li { border-top: 1px solid var(--border); }
    .list a { display: flex; align-items: center; gap: 0.9rem; padding: 0.75rem 1.1rem; color: var(--text); text-decoration: none; }
    .list a:hover, .list a:focus-visible { background: var(--surface-2); }
    .icon { display: grid; place-items: center; flex: none; width: 2.4rem; height: 2.4rem; border-radius: 0.75rem; background: var(--primary-soft); color: var(--primary); font-size: 1.2rem; }
    .text { display: grid; flex: 1; min-width: 0; }
    .text .sub { font-size: 0.8rem; margin: 0; }
    .chevron { color: var(--muted); font-size: 1.4rem; }
    .none { padding: 1rem 1.1rem; color: var(--muted); }
    .empty { display: grid; justify-items: center; gap: 0.5rem; padding: 2.5rem 1.5rem; text-align: center; }
    .empty > span { font-size: 2.5rem; }
    .empty h2 { margin: 0; }
  `,
})
export class ExerciseListPage {
  protected readonly exercises = httpResource<ExerciseSummary[]>(() => '/api/exercises');
  protected readonly types = ROUTINE_TYPES;
  protected readonly link = historyLink;
  protected readonly ago = (iso: string) => daysAgo(iso, localDate());

  protected readonly query = signal('');
  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = this.exercises.value() ?? [];
    return q ? all.filter((e) => e.name.toLowerCase().includes(q)) : all;
  });
}
