import { Icon } from '../../shared/icon';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { RecordKind, formatRecord, minutesAndSeconds, recordValueIn } from '../../records/record.models';
import { formatClock, formatNumber, formatShortDate } from '../../shared/format';

export interface ChartPoint {
  date: string;
  value: number;
  workoutName: string;
  record: boolean;
}

const HEIGHT = 220;
const PAD = { top: 16, right: 18, bottom: 28, left: 56 };

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** A round step for the axis: 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(range: number, ticks: number): number {
  const raw = range / ticks;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * power;
}

/**
 * One exercise over time: a single line with a marker per workout (no legend for one series).
 * Hover or tap a marker for its numbers; the table toggle lives with the parent.
 */
@Component({
  selector: 'app-progress-chart',
  imports: [Icon],
  template: `
    @let c = chart();
    <svg
      [attr.width]="width()"
      [attr.height]="height"
      role="img"
      [attr.aria-label]="summary()"
      (mouseleave)="hovered.set(null)"
    >
      @for (t of c.ticks; track t.value) {
        <line class="grid" [attr.x1]="pad.left" [attr.x2]="width() - pad.right" [attr.y1]="t.y" [attr.y2]="t.y" />
        <text class="tick" [attr.x]="pad.left - 8" [attr.y]="t.y" dy="0.32em" text-anchor="end">{{ t.label }}</text>
      }
      <line class="baseline" [attr.x1]="pad.left" [attr.x2]="width() - pad.right" [attr.y1]="c.bottom" [attr.y2]="c.bottom" />
      @for (l of c.xLabels; track l.date) {
        <text class="tick" [attr.x]="l.x" [attr.y]="c.bottom + 18" [attr.text-anchor]="l.anchor">{{ l.text }}</text>
      }

      <path class="line" [attr.d]="c.path" />
      @for (p of c.points; track $index) {
        <circle class="dot" [class.record]="p.record" [class.active]="hovered() === $index" [attr.cx]="p.x" [attr.cy]="p.y" [attr.r]="p.record ? 6 : 4" />
      }
      <!-- Bigger invisible targets, so markers are easy to hit with a finger. -->
      @for (p of c.points; track $index) {
        <circle class="hit" [attr.cx]="p.x" [attr.cy]="p.y" r="16" (mouseenter)="hovered.set($index)" (click)="hovered.set($index)" />
      }
    </svg>

    @if (hovered() !== null && c.points[hovered()!]; as p) {
      <div class="tooltip" [style.left.px]="p.x" [style.top.px]="p.y" [class.flip]="p.x > width() - 140" [class.left]="p.x < 110">
        <strong>{{ format(p.value) }}</strong>
        <span>{{ date(p.date) }}{{ p.workoutName ? ' · ' + p.workoutName : '' }}</span>
        @if (p.record) {
          <span class="pr"><app-icon name="trophy" /> Personal record</span>
        }
      </div>
    }
  `,
  styleUrl: './progress-chart.scss',
})
export class ProgressChart {
  /** Oldest first. */
  readonly points = input.required<ChartPoint[]>();
  /** A record kind: values come in kg, km… and are shown in the person's units. */
  readonly kind = input<RecordKind | null>(null);
  /** Without a kind (body measurements): values are already in display units, shown with this. */
  readonly formatter = input<((value: number) => string) | null>(null);
  /** What one point is, for screen readers: "workouts", "entries". */
  readonly noun = input('workouts');

  protected readonly height = HEIGHT;
  protected readonly pad = PAD;
  protected readonly width = signal(320);
  protected readonly hovered = signal<number | null>(null);
  protected readonly date = (iso: string) => formatShortDate(iso);
  protected readonly format = (value: number) => {
    const kind = this.kind();
    return kind ? formatRecord(kind, value) : (this.formatter()?.(value) ?? formatNumber(value));
  };

  constructor() {
    // Draw at the real width, so markers stay round and text stays sharp.
    const host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => this.width.set(Math.max(240, Math.floor(entry.contentRect.width))));
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected readonly chart = computed(() => {
    const pts = this.points();
    const w = this.width();
    const bottom = HEIGHT - PAD.bottom;
    // Drawn in the person's units (lb, mi…), so the axis has round numbers in those units.
    const kind = this.kind();
    const shown = (v: number) => (kind ? recordValueIn(kind, v) : v);
    const values = pts.map((p) => shown(p.value));

    // Y: a round range around the values, with some air above and below.
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (lo === hi) {
      const air = Math.max(Math.abs(hi) * 0.1, 1);
      lo -= air;
      hi += air;
    }
    const step = niceStep(hi - lo, 4);
    lo = Math.max(0, Math.floor(lo / step) * step);
    hi = Math.ceil(hi / step) * step;
    const y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - PAD.top);
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push({ value: v, y: y(v), label: this.tickLabel(v) });

    // X: real time between the first and last workout.
    const first = pts.length ? dayNumber(pts[0].date) : 0;
    const span = pts.length > 1 ? dayNumber(pts[pts.length - 1].date) - first : 0;
    const inner = w - PAD.left - PAD.right;
    const x = (iso: string) => (span === 0 ? PAD.left + inner / 2 : PAD.left + ((dayNumber(iso) - first) / span) * inner);

    const points = pts.map((p) => ({ ...p, x: x(p.date), y: y(shown(p.value)) }));
    const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    // First and last day (one label when they are the same day or too close to fit both).
    const xLabels: { date: string; x: number; text: string; anchor: string }[] = [];
    if (points.length) {
      const a = points[0];
      const b = points[points.length - 1];
      const one = b.x - a.x < 110;
      xLabels.push({ date: a.date, x: a.x, text: this.date(a.date), anchor: one ? 'middle' : 'start' });
      if (!one) xLabels.push({ date: b.date, x: b.x, text: this.date(b.date), anchor: 'end' });
    }

    return { ticks, points, path, bottom, xLabels };
  });

  protected readonly summary = computed(() => {
    const pts = this.points();
    if (pts.length === 0) return 'No data';
    const best = pts.filter((p) => p.record).length;
    return `${pts.length} ${this.noun()} from ${this.date(pts[0].date)} to ${this.date(pts[pts.length - 1].date)}, ` +
      `latest ${this.format(pts[pts.length - 1].value)}` + (best ? `, ${best} personal records` : '') + '. The table has every value.';
  });

  private tickLabel(v: number): string {
    // Times as m:ss; the others as plain numbers (the unit is in the chosen metric's name).
    if (this.kind() === 'LongestDuration') return formatClock(v);
    return this.kind() === 'FastestPace' ? minutesAndSeconds(v) : formatNumber(v);
  }
}
