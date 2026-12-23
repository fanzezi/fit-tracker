import { Component } from '@angular/core';
import { ChallengeCard } from './challenge-card';

/** Goals → Challenge: this month's challenge (the same card as on Home) and the earlier months as badges. */
@Component({
  selector: 'app-challenge-page',
  imports: [ChallengeCard],
  template: `
    <div class="page-header">
      <div>
        <h1>Challenge</h1>
        <p class="intro">One target for the month, picked by you. It's on your home page too.</p>
      </div>
    </div>
    <app-challenge-card [showPast]="true" />
  `,
  styles: `
    .intro {
      margin: 0.25rem 0 0;
      color: var(--muted);
    }
  `,
})
export class ChallengePage {}
