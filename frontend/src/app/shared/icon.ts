import { Component, computed, input } from '@angular/core';

/** A circle as path data, so every icon is a list of paths. */
const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/**
 * FitTrack's icons: simple line drawings on a 24×24 grid, drawn in the current text colour (2px rounded strokes,
 * like the navigation icons). One list for the whole app, so everything looks the same.
 */
export const ICONS = {
  activity: ['M3 12h4l2.5-6 4 12 3-8 1.5 2H21'],
  alert: [circle(12, 12, 9), 'M12 7.5v5', 'M12 16.5h.01'],
  calendar: [
    'M6 4.5h12a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2z',
    'M4 10h16',
    'M8 2.5v4',
    'M16 2.5v4',
    'M8 14h.01',
    'M12 14h.01',
    'M16 14h.01',
    'M8 17.5h.01',
    'M12 17.5h.01',
  ],
  chart: ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  clipboard: [
    'M9 3h6a1 1 0 0 1 1 1v1.5a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
    'M16 4.5h1.5a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2H8',
    'M9 11.5h6',
    'M9 15.5h4',
  ],
  compass: [circle(12, 12, 9), 'M15.5 8.5l-2 5-5 2 2-5z'],
  dumbbell: ['M6.5 6.5v11', 'M17.5 6.5v11', 'M3 9v6', 'M21 9v6', 'M6.5 12h11'],
  flag: ['M5 21.5V3.5', 'M5 4h12l-2.5 4.5L17 13H5'],
  flame: [
    'M12 21.5c-3.9 0-7-2.8-7-6.6 0-3.2 2.2-5.4 3.7-7.6.4 1.6 1.2 2.8 2.5 3.3.2-3.6 1.4-6.2 3.3-8.1.6 3.5 4.5 6.6 4.5 11.4 0 4.4-3.1 7.6-7 7.6z',
    'M12 21.5c-1.7 0-3-1.3-3-3.1 0-1.8 1.5-3 3-4.9 1.5 1.9 3 3.1 3 4.9 0 1.8-1.3 3.1-3 3.1z',
  ],
  graduation: ['M2 9.5 12 5l10 4.5-10 4.5z', 'M6 11.5V16c0 1.4 2.7 3 6 3s6-1.6 6-3v-4.5', 'M22 9.5v5'],
  hand: [
    'M8 12.5V5.5a1.5 1.5 0 0 1 3 0V11',
    'M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5',
    'M14 10.5V5.5a1.5 1.5 0 0 1 3 0V14',
    'M8 11a1.5 1.5 0 0 0-3 0v3a7.5 7.5 0 0 0 7.5 7.5A4.5 4.5 0 0 0 17 17v-3',
  ],
  key: [circle(7.5, 15.5, 4.5), 'M10.7 12.3 20 3', 'M16.5 6.5l3 3', 'M14 9l2 2'],
  'map-pin': ['M12 21.5s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z', circle(12, 9.5, 2.5)],
  medal: [
    'M7.5 2.5h3l2 5.5',
    'M16.5 2.5h-3l-1.1 3',
    circle(12, 15, 6),
    'M12 12.3l.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z',
  ],
  moon: ['M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z'],
  party: [
    'M4 20.5l4.5-12 7.5 7.5z',
    'M13.5 9.5c.3-2.2 1.4-3.6 3.5-4',
    'M14.5 13.5c1.6-.9 3.4-.9 5 0',
    'M11 6.5c.4-1.5.1-2.8-.8-4',
    'M19.5 3.5h.01',
    'M20.5 9h.01',
    'M17.5 20h.01',
  ],
  pencil: ['M12.5 20.5h8', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7.5 18.5l-4 1 1-4z'],
  play: ['M7 4.5v15l12-7.5z'],
  plus: ['M12 5v14', 'M5 12h14'],
  rainbow: ['M3 18a9 9 0 0 1 18 0', 'M6.5 18a5.5 5.5 0 0 1 11 0', 'M10 18a2 2 0 0 1 4 0'],
  repeat: ['M17 2.5l3 3-3 3', 'M4 11V9.5a4 4 0 0 1 4-4h12', 'M7 21.5l-3-3 3-3', 'M20 13v1.5a4 4 0 0 1-4 4H4'],
  rocket: [
    'M5.5 15.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.8-.9.7-2.2-.1-3a2.1 2.1 0 0 0-2.9 0z',
    'M12 15l-3-3c1.6-4.5 5.7-8.8 12.5-9.5-.7 6.8-5 10.9-9.5 12.5z',
    'M9 12H5l2.5-3.5H11',
    'M12 15v4l3.5-2.5V13',
    circle(15.5, 8.5, 1.3),
  ],
  ruler: ['M3.5 16.5 16.5 3.5l4 4-13 13z', 'M7.5 12.5l2 2', 'M10.5 9.5l1.5 1.5', 'M13.5 6.5l2 2'],
  run: [
    circle(14.5, 4.5, 1.8),
    'M8.5 10.5l3.5-2.5 3.5 1 2 3.5 2.5.5',
    'M12 8l-1.5 6 3.5 2.5-1 5',
    'M10.5 14l-2.5 3.5H4.5',
  ],
  search: [circle(11, 11, 7), 'M20.5 20.5 16 16'],
  shuffle: ['M16 3.5h4.5V8', 'M3.5 20.5 20.5 3.5', 'M20.5 16v4.5H16', 'M14.5 14.5l6 6', 'M3.5 3.5l5.5 5.5'],
  smile: [circle(12, 12, 9), 'M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8', 'M9 9.5h.01', 'M15 9.5h.01'],
  sparkle: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M19 15.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z'],
  sprout: ['M12 21v-8', 'M12 13c0-4-3-6.5-7.5-6.5 0 4 3 6.5 7.5 6.5z', 'M12 11c0-3.5 2.5-6 7-6 0 3.5-2.5 6-7 6z'],
  stop: ['M7.5 5.5h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z'],
  sun: [
    circle(12, 12, 4),
    'M12 2v2',
    'M12 20v2',
    'M4.9 4.9l1.4 1.4',
    'M17.7 17.7l1.4 1.4',
    'M2 12h2',
    'M20 12h2',
    'M4.9 19.1l1.4-1.4',
    'M17.7 6.3l1.4-1.4',
  ],
  'sun-cloud': [
    'M10 2.5V4',
    'M4.3 5.3l1.1 1.1',
    'M15.7 5.3l-1.1 1.1',
    'M2.5 11H4',
    'M6.5 12a3.5 3.5 0 0 1 6.9-1',
    'M9 20.5h8.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.4 1.6A2.8 2.8 0 0 0 9 20.5z',
  ],
  target: [circle(12, 12, 9), circle(12, 12, 5), circle(12, 12, 1)],
  timer: [circle(12, 13.5, 7.5), 'M12 13.5V9.5', 'M10 2.5h4', 'M18.5 6.5 20 5'],
  trash: [
    'M4 6.5h16',
    'M9.5 6.5V4.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2',
    'M6 6.5l1 13a2 2 0 0 0 2 1.9h6a2 2 0 0 0 2-1.9l1-13',
    'M10 11v6',
    'M14 11v6',
  ],
  'trend-up': ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'],
  trophy: [
    'M8 3.5h8v6a4 4 0 0 1-8 0z',
    'M8 5.5H5.5a3 3 0 0 0 2.7 4',
    'M16 5.5h2.5a3 3 0 0 1-2.7 4',
    'M12 13.5v3.5',
    'M8 20.5h8',
    'M10 17h4l.5 3.5h-5z',
  ],
  upload: ['M12 15V3.5', 'M7 8.5l5-5 5 5', 'M4 15v3.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V15'],
  user: [circle(12, 8, 4), 'M4 21a8 8 0 0 1 16 0'],
  weight: [circle(12, 5, 2), 'M8.6 8.5h6.8a1 1 0 0 1 1 .8l2.6 10.5a1 1 0 0 1-1 1.2H6a1 1 0 0 1-1-1.2L7.6 9.3a1 1 0 0 1 1-.8z', 'M10 14.5h4'],
  yoga: [
    circle(12, 4.5, 1.8),
    'M12 7.5v5.5',
    'M4.5 9.5c2.8 1.6 5 1.6 7.5 0 2.5 1.6 4.7 1.6 7.5 0',
    'M4 19c3-3 5.3-3.3 8-1.2 2.7-2.1 5-1.8 8 1.2',
    'M8 19.5h8',
  ],
} satisfies Record<string, string[]>;

export type IconName = keyof typeof ICONS;

/** `<app-icon name="trophy" />`: 1em square, so it takes the size and colour of the text around it. */
@Component({
  selector: 'app-icon',
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      @for (d of paths(); track $index) {
        <path [attr.d]="d" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      width: 1em;
      height: 1em;
      vertical-align: -0.125em;
    }

    svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: currentColor;
      stroke-width: var(--icon-stroke, 2);
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly paths = computed(() => ICONS[this.name()]);
}
