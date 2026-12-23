import { Icon } from '../shared/icon';
import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Achievement, achievementIcon, achievementTitle } from './achievement.models';

/** "Achievement unlocked": a banner at the bottom for what was just reached. */
@Component({
  selector: 'app-achievement-toast',
  imports: [Icon, RouterLink],
  template: `
    @let first = achievements()[0];
    <section class="toast" role="status" aria-labelledby="toast-title">
      <span class="medal" aria-hidden="true"><app-icon [name]="icon(first)" /></span>
      <div class="text">
        <p class="kicker">{{ achievements().length === 1 ? 'Achievement unlocked' : achievements().length + ' achievements unlocked' }}</p>
        <p id="toast-title" class="name">{{ title(first) }}@if (more()) {<span class="more"> and {{ more() }} more</span>}</p>
      </div>
      <a class="btn small" routerLink="/achievements" (click)="closed.emit()">See all</a>
      <button type="button" class="btn icon" aria-label="Close" (click)="closed.emit()">✕</button>
    </section>
  `,
  styles: `
    :host {
      position: fixed; z-index: 40; left: 50%; transform: translateX(-50%);
      bottom: 1.25rem; width: min(30rem, calc(100% - 1.5rem));
    }
    /* Above the phone tab bar. */
    @media (max-width: 60rem) { :host { bottom: calc(5.25rem + env(safe-area-inset-bottom)); } }
    .toast {
      display: flex; align-items: center; gap: 0.75rem; padding: 0.7rem 0.7rem 0.7rem 0.8rem;
      border-radius: 1rem; background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow-float);
      animation: rise 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.2);
    }
    .medal {
      display: grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; border-radius: 50%;
      background: var(--accent-gradient); color: var(--on-accent); font-size: 1.35rem; box-shadow: var(--shadow-small);
    }
    .text { flex: 1; min-width: 0; }
    p { margin: 0; }
    .kicker { font-size: 0.75rem; font-weight: 600; color: var(--primary); text-transform: uppercase; letter-spacing: 0.04em; }
    .name { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .more { font-weight: 500; color: var(--muted); }
    .btn.small { padding: 0.4rem 0.75rem; font-size: 0.85rem; white-space: nowrap; }
    @keyframes rise { from { opacity: 0; transform: translateY(1rem) scale(0.96); } }
    @media (prefers-reduced-motion: reduce) { .toast { animation: none; } }
  `,
})
export class AchievementToast {
  /** Newest first: the first is named, the rest counted. */
  readonly achievements = input.required<Achievement[]>();
  readonly closed = output();

  protected readonly more = computed(() => this.achievements().length - 1);
  protected readonly title = achievementTitle;
  protected readonly icon = achievementIcon;
}
