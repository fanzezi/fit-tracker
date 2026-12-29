import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ApiAppearance, Appearance, DEFAULT_APPEARANCE, ThemeService } from './theme.service';

describe('ThemeService', () => {
  const root = document.documentElement;
  let deviceIsLight: boolean;
  const browserBar = document.createElement('meta');
  let deviceChanged: (e: { matches: boolean }) => void;

  /** A new service, as after a page load, with a pretend device setting. */
  function start(): ThemeService {
    TestBed.resetTestingModule();
    const fakeDocument = {
      documentElement: root,
      querySelector: (selector: string) => (selector.includes('theme-color') ? browserBar : null),
      querySelectorAll: () => [],
      defaultView: {
        matchMedia: () => ({
          matches: deviceIsLight,
          addEventListener: (_: string, listener: typeof deviceChanged) => (deviceChanged = listener),
        }),
      },
    };
    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: fakeDocument }] });
    const service = TestBed.inject(ThemeService);
    TestBed.tick();
    return service;
  }

  beforeEach(() => {
    localStorage.clear();
    deviceIsLight = false;
  });

  afterEach(() => {
    localStorage.clear();
    for (const key of ['theme', 'accent', 'background', 'textSize', 'corners', 'motion']) delete root.dataset[key];
    vi.useRealTimers();
  });

  it('follows the device until something is chosen, also when the device changes', () => {
    const service = start();
    expect(service.choice()).toBe('system');
    expect(root.dataset['theme']).toBe('dark');

    deviceChanged({ matches: true });
    TestBed.tick();
    expect(root.dataset['theme']).toBe('light');
  });

  it('remembers the choice after a reload, whatever the device says', () => {
    start().choose('dark');
    deviceIsLight = true;

    expect(start().choice()).toBe('dark');
    expect(root.dataset['theme']).toBe('dark');
  });

  it('toggles from what is on screen', () => {
    deviceIsLight = true;
    const service = start();

    service.toggle();
    TestBed.tick();
    expect(service.choice()).toBe('dark');
    expect(root.dataset['theme']).toBe('dark');

    service.toggle();
    expect(service.choice()).toBe('light');
  });

  it('colours the bar of the phone browser like the page, also for another accent', () => {
    const service = start();
    const barFor = (changes: Partial<Appearance>) => {
      service.update(changes);
      TestBed.tick();
      return browserBar.getAttribute('content');
    };
    expect(barFor({ theme: 'light' })).toBe('#edf5ea');
    expect(barFor({ accent: 'Violet' })).toBe('#edeaf5');
    expect(barFor({ accent: 'Ocean' })).toBe('#eaeef5');
    expect(barFor({ theme: 'dark' })).toBe('#0c0c10');
  });

  it('ignores an unknown saved value', () => {
    localStorage.setItem('fittrack.theme', 'purple');
    expect(start().choice()).toBe('system');
  });

  it('puts every setting on the page and remembers them, keeping a choice from before there were more', () => {
    localStorage.setItem('fittrack.theme', 'light'); // saved by the earlier version
    const service = start();
    expect(service.appearance()).toEqual({ ...DEFAULT_APPEARANCE, theme: 'light' });
    expect(root.dataset['accent']).toBe('default');

    service.update({ accent: 'Ocean', background: 'Plain', textSize: 'Large', corners: 'Square', reduceMotion: true });
    TestBed.tick();
    expect({ ...root.dataset }).toMatchObject({
      theme: 'light', accent: 'ocean', background: 'plain', textSize: 'large', corners: 'square', motion: 'reduced',
    });

    expect(start().appearance()).toEqual({
      theme: 'light', accent: 'Ocean', background: 'Plain', textSize: 'Large', corners: 'Square', reduceMotion: true,
    });

    service.reset();
    expect(start().appearance()).toEqual(DEFAULT_APPEARANCE);
  });

  it('uses the default for any saved setting it does not know', () => {
    localStorage.setItem('fittrack.appearance', JSON.stringify({ theme: 'dark', accent: 'Neon', textSize: 'Huge', reduceMotion: 'yes' }));
    expect(start().appearance()).toEqual({ ...DEFAULT_APPEARANCE, theme: 'dark' });
  });

  describe('on the account', () => {
    const fromServer = (changes: Partial<ApiAppearance>): ApiAppearance => ({
      theme: 'System', accent: 'Default', background: 'Decorated', textSize: 'Medium', corners: 'Rounded', reduceMotion: false, ...changes,
    });

    it('takes the look saved on the account when signing in', () => {
      const service = start();
      const save = vi.fn(() => Promise.resolve());
      service.adopt(fromServer({ theme: 'Light', accent: 'Violet' }), save);
      TestBed.tick();

      expect(service.appearance()).toEqual({ ...DEFAULT_APPEARANCE, theme: 'light', accent: 'Violet' });
      expect(root.dataset['accent']).toBe('violet');
      expect(start().appearance().accent).toBe('Violet'); // remembered here too, for the next visit
      expect(save).not.toHaveBeenCalled();
    });

    it('keeps what this browser had when the account has nothing chosen yet, and saves it there', async () => {
      vi.useFakeTimers();
      localStorage.setItem('fittrack.theme', 'dark');
      const service = start();
      const save = vi.fn(() => Promise.resolve());
      service.adopt(fromServer({}), save);

      await vi.runAllTimersAsync();
      expect(service.choice()).toBe('dark');
      expect(save).toHaveBeenCalledExactlyOnceWith(fromServer({ theme: 'Dark' }));
    });

    it('saves changes once after quick clicks, and stops after signing out', async () => {
      vi.useFakeTimers();
      const service = start();
      const save = vi.fn(() => Promise.resolve());
      service.adopt(fromServer({}), save);

      service.update({ accent: 'Rose' });
      service.update({ accent: 'Berry' });
      service.choose('dark');
      await vi.runAllTimersAsync();
      expect(save).toHaveBeenCalledExactlyOnceWith(fromServer({ theme: 'Dark', accent: 'Berry' }));

      // A later update of the user (a new photo, say) does not undo what was just chosen.
      service.adopt(fromServer({}), save);
      expect(service.appearance().accent).toBe('Berry');

      service.release();
      service.update({ accent: 'Green' });
      await vi.runAllTimersAsync();
      expect(save).toHaveBeenCalledTimes(1);
      expect(service.appearance().accent).toBe('Green'); // still applies on screen
    });

    it('keeps the look on screen when saving fails', async () => {
      vi.useFakeTimers();
      const service = start();
      service.adopt(fromServer({}), () => Promise.reject(new Error('offline')));
      service.update({ corners: 'Soft' });
      await vi.runAllTimersAsync();
      expect(service.appearance().corners).toBe('Soft');
    });
  });
});
