import { Component, computed, input } from '@angular/core';
import { ProgramItem, describeItem, toBlocks } from '../program.models';

/** A program day's exercises: supersets grouped, drop sets and cardio marked. */
@Component({
  selector: 'app-program-day',
  template: `
    <ol class="blocks">
      @for (block of blocks(); track $index) {
        @if (block.superset) {
          <li class="superset">
            <span class="superset-label">Superset · {{ block.sets }} sets</span>
            <ul>
              @for (item of block.items; track item.id) {
                <li class="item">
                  <span class="name">{{ item.name }}</span>
                  <span class="values">{{ describe(item, true) }}</span>
                </li>
              }
            </ul>
          </li>
        } @else {
          @let item = block.items[0];
          <li class="item" [class.timed]="item.durationMinutes != null">
            <span class="name">
              @if (item.durationMinutes != null) {
                <span class="tag cardio">Cardio</span>
              }
              {{ item.name }}
              @if (item.dropset) {
                <span class="tag">Drop set</span>
              }
            </span>
            <span class="values">{{ describe(item) }}</span>
          </li>
        }
      }
    </ol>
  `,
  styles: `
    .blocks,
    ul {
      display: grid;
      gap: 0.4rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.55rem 0.8rem;
      border-radius: var(--radius-sm);
      background: var(--surface-2);
    }

    .name {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
      font-weight: 600;
    }

    .values {
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .superset {
      display: grid;
      gap: 0.35rem;
      padding: 0.5rem;
      border: 1px dashed rgb(var(--primary-rgb) / 0.45);
      border-radius: calc(var(--radius-sm) + 0.25rem);

      .item {
        background: var(--surface-3);
      }
    }

    .superset-label {
      padding: 0 0.3rem;
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--primary);
    }

    .tag {
      padding: 0 0.45rem;
      border-radius: var(--radius-pill);
      background: var(--primary-soft);
      color: var(--primary);
      font-size: 0.7rem;
      font-weight: 700;
    }

    .tag.cardio {
      background: var(--surface-3);
      color: var(--muted);
    }
  `,
})
export class ProgramDayView {
  readonly items = input.required<ProgramItem[]>();

  protected readonly blocks = computed(() => toBlocks(this.items()));
  protected readonly describe = describeItem;
}
