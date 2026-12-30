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
  styleUrl: '../shared/toast.scss',
})
export class AchievementToast {
  /** Newest first: the first is named, the rest counted. */
  readonly achievements = input.required<Achievement[]>();
  readonly closed = output();

  protected readonly more = computed(() => this.achievements().length - 1);
  protected readonly title = achievementTitle;
  protected readonly icon = achievementIcon;
}
