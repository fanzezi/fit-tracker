import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';

export type Theme = 'light' | 'dark';
/** "system" follows the device's own light/dark setting, also when it changes. */
export type ThemeChoice = 'system' | Theme;
export type AccentColor = 'Default' | 'Rose' | 'Green' | 'Ocean' | 'Violet' | 'Sunset' | 'Berry';
export type BackgroundStyle = 'Decorated' | 'Plain' | 'Aurora' | 'Dots' | 'Grid' | 'Ripples';
export type TextSize = 'Small' | 'Medium' | 'Large';
export type CornerStyle = 'Rounded' | 'Soft' | 'Square';

/** How the app looks. The API spells the theme "System" | "Light" | "Dark"; see toApi / fromApi. */
export interface Appearance {
  theme: ThemeChoice;
  accent: AccentColor;
  background: BackgroundStyle;
  textSize: TextSize;
  corners: CornerStyle;
  reduceMotion: boolean;
}

/** As in User.appearance (GET /api/auth/me) and PUT /api/profile/appearance. */
export interface ApiAppearance extends Omit<Appearance, 'theme'> {
  theme: 'System' | 'Light' | 'Dark';
}

export const DEFAULT_APPEARANCE: Appearance = {
  theme: 'system',
  accent: 'Default',
  background: 'Decorated',
  textSize: 'Medium',
  corners: 'Rounded',
  reduceMotion: false,
};

const STORAGE_KEY = 'fittrack.appearance'; // also read by the script in index.html
const OLD_THEME_KEY = 'fittrack.theme'; // before there was more to choose than the theme
/** The phone browser's own bar gets the page's --background (styles.scss). In the light theme that follows the accent. */
const DARK_BAR = '#0c0c10';
const LIGHT_BAR: Record<AccentColor, string> = {
  Default: '#edf5ea',
  Rose: '#f5eaee',
  Green: '#edf5ea',
  Ocean: '#eaeef5',
  Violet: '#edeaf5',
  Sunset: '#f5efea',
  Berry: '#f5eaf0',
};
const SAVE_DELAY_MS = 400;

/**
 * The look of the app: theme, accent colour, background, text size, corners and motion.
 * Applied as data-* attributes on <html> (the colours are in styles.scss), remembered in this browser so the
 * next visit starts right, and saved on the account once signed in so it follows the person to every device.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly deviceQuery = this.document.defaultView?.matchMedia?.('(prefers-color-scheme: light)');
  private readonly deviceIsLight = signal(this.deviceQuery?.matches ?? false);

  private readonly _appearance = signal<Appearance>(readLocal());
  readonly appearance = this._appearance.asReadonly();
  readonly choice = computed(() => this._appearance().theme);

  /** The theme on screen now. */
  readonly theme = computed<Theme>(() => {
    const choice = this.choice();
    if (choice !== 'system') return choice;
    return this.deviceIsLight() ? 'light' : 'dark';
  });

  /** Set while signed in (by AuthService): changes are then saved on the account too. */
  private save: ((appearance: ApiAppearance) => Promise<unknown>) | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.deviceQuery?.addEventListener('change', (e) => this.deviceIsLight.set(e.matches));

    effect(() => {
      const a = this._appearance();
      const root = this.document.documentElement.dataset;
      root['theme'] = this.theme();
      root['accent'] = a.accent.toLowerCase();
      root['background'] = a.background.toLowerCase();
      root['textSize'] = a.textSize.toLowerCase();
      root['corners'] = a.corners.toLowerCase();
      root['motion'] = a.reduceMotion ? 'reduced' : 'full';
      const bar = this.theme() === 'dark' ? DARK_BAR : LIGHT_BAR[a.accent];
      this.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar);
    });
  }

  /** Change one or more settings: shown at once, saved shortly after (quick clicks make one save). */
  update(changes: Partial<Appearance>): void {
    this._appearance.update((a) => ({ ...a, ...changes }));
    writeLocal(this._appearance());
    if (this.save) this.scheduleSave();
  }

  choose(choice: ThemeChoice): void {
    this.update({ theme: choice });
  }

  toggle(): void {
    this.choose(this.theme() === 'dark' ? 'light' : 'dark');
  }

  reset(): void {
    this.update(DEFAULT_APPEARANCE);
  }

  /**
   * After sign-in (AuthService): the account's look wins. Except the first time after this feature arrived: an
   * account still on the defaults takes what this browser already had, so nobody loses their theme.
   */
  adopt(saved: ApiAppearance | undefined, save: (appearance: ApiAppearance) => Promise<unknown>): void {
    // Only when signing in: later updates of the user (a new photo, say) must not undo a change being saved.
    const signingIn = !this.save;
    this.save = save;
    if (!signingIn || !saved) return;
    const fromAccount = fromApi(saved);
    const local = this._appearance();
    if (same(fromAccount, DEFAULT_APPEARANCE) && !same(local, DEFAULT_APPEARANCE)) {
      this.scheduleSave(0);
      return;
    }
    this._appearance.set(fromAccount);
    writeLocal(fromAccount);
  }

  /** After sign-out: keep the look on screen, but stop saving it to an account. */
  release(): void {
    this.save = null;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  private scheduleSave(delay = SAVE_DELAY_MS): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      // If saving fails the look still applies here; the next change tries again.
      void this.save?.(toApi(this._appearance())).catch(() => undefined);
    }, delay);
  }
}

export function toApi(a: Appearance): ApiAppearance {
  return { ...a, theme: a.theme === 'system' ? 'System' : a.theme === 'light' ? 'Light' : 'Dark' };
}

export function fromApi(a: ApiAppearance): Appearance {
  return { ...DEFAULT_APPEARANCE, ...a, theme: a.theme === 'Light' ? 'light' : a.theme === 'Dark' ? 'dark' : 'system' };
}

function same(a: Appearance, b: Appearance): boolean {
  return (Object.keys(DEFAULT_APPEARANCE) as (keyof Appearance)[]).every((k) => a[k] === b[k]);
}

const OPTIONS: { [K in keyof Appearance]: readonly Appearance[K][] } = {
  theme: ['system', 'light', 'dark'],
  accent: ['Default', 'Rose', 'Green', 'Ocean', 'Violet', 'Sunset', 'Berry'],
  background: ['Decorated', 'Plain', 'Aurora', 'Dots', 'Grid', 'Ripples'],
  textSize: ['Small', 'Medium', 'Large'],
  corners: ['Rounded', 'Soft', 'Square'],
  reduceMotion: [false, true],
};

/** What this browser remembers. Anything unknown (an old or edited value) falls back to the default. */
function readLocal(): Appearance {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Record<keyof Appearance, unknown>>;
      const result = { ...DEFAULT_APPEARANCE };
      for (const key of Object.keys(OPTIONS) as (keyof Appearance)[]) {
        if ((OPTIONS[key] as readonly unknown[]).includes(saved[key])) (result as Record<string, unknown>)[key] = saved[key];
      }
      return result;
    }
    const oldTheme = localStorage.getItem(OLD_THEME_KEY);
    return { ...DEFAULT_APPEARANCE, theme: oldTheme === 'light' || oldTheme === 'dark' ? oldTheme : 'system' };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

function writeLocal(a: Appearance): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(a));
  } catch {
    // Storage is blocked: the look still applies until the page is closed.
  }
}
