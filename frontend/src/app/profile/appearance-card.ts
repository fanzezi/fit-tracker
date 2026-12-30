import { Component, computed, inject } from '@angular/core';
import {
  AccentColor,
  Appearance,
  BackgroundStyle,
  CornerStyle,
  DEFAULT_APPEARANCE,
  TextSize,
  Theme,
  ThemeChoice,
  ThemeService,
} from '../core/theme.service';

interface Option<T> {
  value: T;
  label: string;
}

/** Each accent's gradient in each theme, for the swatches (the real colours are in styles.scss). */
const SWATCHES: Record<AccentColor, Record<Theme, [string, string]>> = {
  Default: { dark: ['#e11d48', '#c93d0a'], light: ['#15803d', '#0f766e'] },
  Rose: { dark: ['#e11d48', '#c93d0a'], light: ['#be123c', '#c2410c'] },
  Green: { dark: ['#15803d', '#0f766e'], light: ['#15803d', '#0f766e'] },
  Ocean: { dark: ['#2563eb', '#0369a1'], light: ['#1d4ed8', '#0369a1'] },
  Violet: { dark: ['#7c3aed', '#a21caf'], light: ['#6d28d9', '#86198f'] },
  Sunset: { dark: ['#c2410c', '#b45309'], light: ['#c2410c', '#a16207'] },
  Berry: { dark: ['#be185d', '#9d174d'], light: ['#be185d', '#9d174d'] },
};

/** Profile → Appearance: theme, accent colour, background, text size, corners and animations. Changes show at once. */
@Component({
  selector: 'app-appearance-card',
  templateUrl: './appearance-card.html',
  styleUrls: ['./appearance-card.scss', '../shared/switch.scss'],
})
export class AppearanceCard {
  protected readonly theme = inject(ThemeService);
  protected readonly look = this.theme.appearance;

  protected readonly themes: Option<ThemeChoice>[] = [
    { value: 'system', label: 'Device' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];
  protected readonly accents: Option<AccentColor>[] = [
    { value: 'Default', label: 'FitTrack' },
    { value: 'Rose', label: 'Rose' },
    { value: 'Green', label: 'Green' },
    { value: 'Ocean', label: 'Ocean' },
    { value: 'Violet', label: 'Violet' },
    { value: 'Sunset', label: 'Sunset' },
    { value: 'Berry', label: 'Berry' },
  ];
  protected readonly backgrounds: (Option<BackgroundStyle> & { hint: string })[] = [
    { value: 'Decorated', label: 'Decorated', hint: '' }, // see decoration()
    { value: 'Plain', label: 'Plain', hint: 'Just the background color.' },
    { value: 'Aurora', label: 'Aurora', hint: 'Soft light in your color, like the northern lights.' },
    { value: 'Dots', label: 'Dots', hint: 'A fine dot pattern in your color.' },
    { value: 'Grid', label: 'Grid', hint: 'Faint lines, like graph paper.' },
    { value: 'Ripples', label: 'Ripples', hint: 'Rings spreading from the corner, like a drop in water.' },
  ];

  protected readonly backgroundHint = computed(() => {
    const chosen = this.look().background;
    if (chosen === 'Decorated') return 'With ' + this.decoration() + ' behind the pages.';
    return this.backgrounds.find((b) => b.value === chosen)?.hint ?? '';
  });
  protected readonly textSizes: Option<TextSize>[] = [
    { value: 'Small', label: 'Small' },
    { value: 'Medium', label: 'Default' },
    { value: 'Large', label: 'Large' },
  ];
  protected readonly cornerStyles: Option<CornerStyle>[] = [
    { value: 'Rounded', label: 'Rounded' },
    { value: 'Soft', label: 'Soft' },
    { value: 'Square', label: 'Square' },
  ];

  /** "Leaves" in light, "glow" in dark: what Decorated means right now. */
  protected readonly decoration = computed(() => (this.theme.theme() === 'light' ? 'leaves' : 'soft glow'));

  protected readonly isDefault = computed(() =>
    (Object.keys(DEFAULT_APPEARANCE) as (keyof Appearance)[]).every((k) => this.look()[k] === DEFAULT_APPEARANCE[k]),
  );

  protected swatch(accent: AccentColor): string {
    const [from, to] = SWATCHES[accent][this.theme.theme()];
    return `linear-gradient(135deg, ${from}, ${to})`;
  }

  protected set(changes: Partial<Appearance>): void {
    this.theme.update(changes);
  }
}
