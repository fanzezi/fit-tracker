import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../shared/icon';
import { GarminSynced } from './garmin.models';

/** What importing new Garmin runs did: a banner at the bottom. */
@Component({
  selector: 'app-garmin-toast',
  imports: [Icon, RouterLink],
  template: `
    @let t = text();
    <section class="toast" role="status" aria-labelledby="garmin-toast-title">
      <span class="medal" aria-hidden="true"><app-icon name="run" /></span>
      <div class="text">
        <p class="kicker">{{ t.kicker }}</p>
        <p id="garmin-toast-title" class="name">{{ t.name }}</p>
      </div>
      <a class="btn small" [routerLink]="t.link" (click)="closed.emit()">{{ t.action }}</a>
      <button type="button" class="btn icon" aria-label="Close" (click)="closed.emit()">✕</button>
    </section>
  `,
  styleUrl: '../shared/toast.scss',
})
export class GarminToast {
  readonly news = input.required<GarminSynced>();
  readonly closed = output();

  protected readonly text = computed(() => {
    const { imported, waiting, refused } = this.news();
    if (refused) return { kicker: 'Garmin import stopped', name: 'Your key may have expired', action: 'Details', link: ['/garmin'] };
    if (imported.length === 0) {
      return { kicker: 'New from Garmin', name: waiting === 1 ? 'Did you log this run?' : `Did you log these ${waiting} runs?`, action: 'Check', link: ['/garmin'] };
    }
    const kicker = 'Imported from Garmin';
    const name = imported.length === 1 ? imported[0].name : `${imported.length} runs`;
    if (waiting > 0) return { kicker, name: `${name}, ${waiting} to check`, action: 'Check', link: ['/garmin'] };
    return imported.length === 1
      ? { kicker, name, action: 'See it', link: ['/workouts', imported[0].id] }
      : { kicker, name, action: 'See all', link: ['/garmin'] };
  });
}
