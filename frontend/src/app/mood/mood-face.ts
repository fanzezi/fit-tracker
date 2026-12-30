import { Component, computed, input } from '@angular/core';
import { circle } from '../shared/icon';
import { moodFor } from './mood.models';

/** Mouths and eyebrows from awful (1) to great (5); the eyes are the same on every face. */
const FACES: Record<number, string[]> = {
  1: ['M8 17c2.2-2.4 5.8-2.4 8 0', 'M7 9l3-1.4', 'M17 9l-3-1.4'],
  2: ['M8.5 16.3c2-1.3 5-1.3 7 0'],
  3: ['M8.5 15.5h7'],
  4: ['M8.5 14.5c2 1.6 5 1.6 7 0'],
  5: ['M8 13.8h8c0 2.3-1.8 3.9-4 3.9s-4-1.6-4-3.9z'],
};

/**
 * A mood as a drawn face: a circle in the mood's colour with eyes and a mouth. 1em square, like the icons.
 * Decorative: say the mood's name in text next to it (or on the button it is in).
 */
@Component({
  selector: 'app-mood-face',
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path class="head" [attr.d]="head" [attr.fill]="color()" />
      <circle class="eye" cx="9" cy="11" r="1.25" />
      <circle class="eye" cx="15" cy="11" r="1.25" />
      @for (d of features(); track $index) {
        <path [attr.d]="d" [class.open]="score() === 5 && $index === 0" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      width: 1em;
      height: 1em;
      vertical-align: -0.15em;
    }

    svg {
      width: 100%;
      height: 100%;
    }

    path.head {
      stroke: #2b2118;
      stroke-width: 1.4;
    }

    .eye {
      fill: #2b2118;
    }

    path:not(.head) {
      fill: none;
      stroke: #2b2118;
      stroke-width: 1.5;
      stroke-linecap: round;
      stroke-linejoin: round;

      &.open {
        fill: #2b2118;
      }
    }
  `,
})
export class MoodFace {
  /** 1 (awful) to 5 (great). */
  readonly score = input.required<number>();
  protected readonly head = circle(12, 12, 10);
  protected readonly color = computed(() => moodFor(this.score()).color);
  protected readonly features = computed(() => FACES[this.score()] ?? FACES[3]);
}
