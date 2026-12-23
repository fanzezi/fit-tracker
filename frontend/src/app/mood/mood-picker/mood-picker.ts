import { MoodFace } from '../mood-face';
import { Component, input, model } from '@angular/core';
import { MOODS } from '../mood.models';

/**
 * Row of five faces. Two-way bindable: <app-mood-picker [(score)]="mySignal" />
 */
@Component({
  selector: 'app-mood-picker',
  imports: [MoodFace],
  template: `
    <div class="faces" role="group" [attr.aria-label]="label()">
      @for (mood of moods; track mood.score) {
        <button
          type="button"
          class="face"
          [class.selected]="score() === mood.score"
          [attr.aria-pressed]="score() === mood.score"
          [style.--mood-color]="mood.color"
          [disabled]="disabled()"
          (click)="score.set(mood.score)"
        >
          <app-mood-face class="emoji" [score]="mood.score" />
          <span class="label">{{ mood.label }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    .faces {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 0.4rem;
    }

    .face {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.1rem;
      padding: 0.5rem 0.1rem;
      border: 2px solid transparent;
      border-radius: 0.75rem;
      background: var(--surface-2);
      font: inherit;
      cursor: pointer;
      transition: transform 0.1s, border-color 0.1s;

      &:hover:not(:disabled) {
        transform: translateY(-2px);
      }

      &.selected {
        border-color: color-mix(in srgb, var(--mood-color) var(--mood-edge), var(--text));
        background: color-mix(in srgb, var(--mood-color) 22%, var(--surface-2));
      }

      &:disabled {
        cursor: default;
        opacity: 0.6;
      }
    }

    .emoji {
      font-size: 1.9rem;
      line-height: 1.2;
    }

    .label {
      font-size: 0.75rem;
      font-weight: 500;
      color: var(--muted);
    }
  `,
})
export class MoodPicker {
  readonly score = model<number | null>(null);
  readonly disabled = input(false);
  readonly label = input('How do you feel?');

  protected readonly moods = MOODS;
}
