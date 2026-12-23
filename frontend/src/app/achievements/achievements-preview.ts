import { Icon } from '../shared/icon';
import { Component, computed, inject, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatShortDate } from '../shared/format';
import {
  achievementIcon,
  achievementPercent,
  achievementProgress,
  achievementTitle,
  isChallenge,
  nextUp,
  unlockedNewestFirst,
} from './achievement.models';
import { AchievementService } from './achievement.service';

/** On the profile page: the latest achievements, the closest ones, and a link to all of them. */
@Component({
  selector: 'app-achievements-preview',
  imports: [Icon, RouterLink],
  template: `
    <section class="card preview" aria-labelledby="achievements-title">
      <div class="head">
        <h2 id="achievements-title">Achievements</h2>
        @if (achievements.hasValue()) {
          <span class="muted">{{ unlockedCount() }} of {{ total() }}</span>
        }
        <a class="see-all" routerLink="/achievements">See all</a>
      </div>

      @if (achievements.error()) {
        <p class="alert">Couldn't load your achievements.</p>
      } @else if (achievements.hasValue()) {
        @if (latest().length) {
          <ul class="latest">
            @for (a of latest(); track a.key) {
              <li [title]="'Unlocked ' + date(a.achievedOn!)">
                <span class="medal" aria-hidden="true"><app-icon [name]="icon(a)" /></span>
                <span class="text"><strong>{{ title(a) }}</strong><span>{{ date(a.achievedOn!) }}</span></span>
              </li>
            }
          </ul>
        } @else {
          <p class="empty">Nothing unlocked yet. Your first workout gets you the first one.</p>
        }
        @if (next().length) {
          <h3>Closest</h3>
          <ul class="next">
            @for (a of next(); track a.key) {
              <li>
                <span class="medal locked" aria-hidden="true"><app-icon [name]="icon(a)" /></span>
                <span class="next-text">
                  <span class="next-row"><strong>{{ title(a) }}</strong><span class="muted">{{ progress(a) }}</span></span>
                  <span class="bar" role="progressbar" [attr.aria-label]="title(a)" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="percent(a)">
                    <span [style.width.%]="percent(a)"></span>
                  </span>
                </span>
              </li>
            }
          </ul>
        }
      } @else {
        <p class="empty">Loading…</p>
      }
    </section>
  `,
  styles: `
    .preview { display: grid; gap: 1rem; padding: 1.25rem; }
    .head { display: flex; align-items: baseline; gap: 0.6rem; }
    h2 { margin: 0; font-size: 1.1rem; }
    h3 { margin: 0; font-size: 0.95rem; }
    .muted { color: var(--muted); font-size: 0.85rem; font-weight: 500; }
    .see-all { margin-left: auto; color: var(--primary); font-weight: 600; font-size: 0.9rem; text-decoration: none; }
    .see-all:hover { text-decoration: underline; }
    .empty { color: var(--muted); margin: 0; }
    ul { list-style: none; margin: 0; padding: 0; }
    .latest { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(12rem, 100%), 1fr)); gap: 0.5rem; }
    .latest li { display: flex; gap: 0.6rem; align-items: center; padding: 0.55rem 0.7rem; border-radius: var(--radius-sm);
      background: var(--primary-soft); }
    .medal { display: grid; place-items: center; flex: none; width: 2.2rem; height: 2.2rem; border-radius: 50%;
      background: var(--surface); color: var(--primary); font-size: 1.1rem; box-shadow: var(--shadow-small); }
    .medal.locked { color: var(--muted); filter: grayscale(1); opacity: 0.6; box-shadow: none; background: var(--surface-2); }
    .text { display: grid; min-width: 0; font-size: 0.85rem;
      strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      span { color: var(--muted); font-size: 0.78rem; } }
    .next { display: grid; gap: 0.6rem; }
    .next li { display: flex; gap: 0.6rem; align-items: center; }
    .next-text { display: grid; gap: 0.3rem; flex: 1; min-width: 0; font-size: 0.875rem; }
    .next-row { display: flex; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; }
    .bar { display: block; height: 0.45rem; border-radius: 99px; background: var(--surface-3); overflow: hidden;
      span { display: block; height: 100%; border-radius: inherit; background: var(--primary); } }
  `,
})
export class AchievementsPreview {
  private readonly service = inject(AchievementService);
  protected readonly achievements = resource({ loader: () => this.service.list() });

  private readonly fixed = computed(() => (this.achievements.value() ?? []).filter((a) => !isChallenge(a)));
  protected readonly unlockedCount = computed(() => this.fixed().filter((a) => a.achievedOn).length);
  protected readonly total = computed(() => this.fixed().length);
  protected readonly latest = computed(() => unlockedNewestFirst(this.achievements.value() ?? []).slice(0, 4));
  protected readonly next = computed(() => nextUp(this.achievements.value() ?? [], 3));

  protected readonly title = achievementTitle;
  protected readonly icon = achievementIcon;
  protected readonly progress = achievementProgress;
  protected readonly percent = achievementPercent;
  protected readonly date = (iso: string) => formatShortDate(iso);
}
