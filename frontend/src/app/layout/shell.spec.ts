import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { Component } from '@angular/core';
import { vi } from 'vitest';
import { AchievementService } from '../achievements/achievement.service';
import { AuthService } from '../core/auth.service';
import { GarminSync } from '../garmin/garmin-sync.service';
import { GarminSynced } from '../garmin/garmin.models';
import { MoodEntry } from '../mood/mood.models';
import { MoodService } from '../mood/mood.service';
import { Shell } from './shell';

@Component({ template: '' })
class Blank {}

const fakeAchievements = () => ({ unlocked: signal([]), check: vi.fn().mockResolvedValue(undefined), markSeen: vi.fn() });
const fakeGarmin = (news: GarminSynced | null = null) => ({ news: signal(news), run: vi.fn(), resume: vi.fn() });

describe('Shell: daily mood prompt', () => {
  async function render(today: MoodEntry | null | undefined, dismissed = false, url = '/routines') {
    const mood = {
      todayEntry: signal(today),
      promptDismissed: signal(dismissed),
      loadToday: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter([
          { path: 'routines', component: Blank },
          { path: 'mood', component: Blank },
          { path: 'goals', component: Blank },
        ]),
        { provide: MoodService, useValue: mood },
        { provide: AchievementService, useValue: fakeAchievements() },
        { provide: GarminSync, useValue: fakeGarmin() },
        { provide: AuthService, useValue: { user: signal(null), logout: vi.fn() } },
      ],
    });
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const entry: MoodEntry = { date: '2026-12-17', score: 5, note: null, updatedAt: '' };

  it("asks when today isn't logged yet", async () => {
    const el = await render(null);
    expect(el.querySelector('app-mood-prompt')).toBeTruthy();
  });

  it('does not ask once today is logged, and shows the emoji in the nav', async () => {
    const el = await render(entry);
    expect(el.querySelector('app-mood-prompt')).toBeNull();
    expect(el.querySelector('.nav-emoji')?.getAttribute('title')).toBe('Today: Great');
    expect(el.querySelector('app-mood-face.nav-emoji .head')?.getAttribute('fill')).toBe('#4caf50');
  });

  it('does not ask after "Not now"', async () => {
    const el = await render(null, true);
    expect(el.querySelector('app-mood-prompt')).toBeNull();
  });

  it('does not ask while still loading', async () => {
    const el = await render(undefined);
    expect(el.querySelector('app-mood-prompt')).toBeNull();
  });

  it('does not ask on the mood page itself', async () => {
    const el = await render(null, false, '/mood');
    expect(el.querySelector('app-mood-prompt')).toBeNull();
  });
});

describe('Shell: More tab on phones', () => {
  // The test DOM has no <dialog> methods (browsers do): stand-ins that behave the same.
  beforeEach(() => {
    const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
    proto.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto.close ??= function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  async function render(url = '/routines') {
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter([
          { path: 'routines', component: Blank },
          { path: 'goals', component: Blank },
          { path: 'achievements', component: Blank },
        ]),
        { provide: MoodService, useValue: { todayEntry: signal(undefined), promptDismissed: signal(false), loadToday: vi.fn().mockResolvedValue(undefined) } },
        { provide: AuthService, useValue: { user: signal(null), logout: vi.fn() } },
        { provide: AchievementService, useValue: fakeAchievements() },
        { provide: GarminSync, useValue: fakeGarmin() },
      ],
    });
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, more: el.querySelector<HTMLButtonElement>('.tab-bar .more')!, sheet: el.querySelector<HTMLDialogElement>('dialog.more-sheet')! };
  }

  it('opens a sheet with the pages the tab bar has no room for', async () => {
    const { fixture, more, sheet } = await render();
    expect(more.getAttribute('aria-expanded')).toBe('false');

    more.click();
    await fixture.whenStable();
    expect(sheet.open).toBe(true);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect([...sheet.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/goals', '/mood', '/account']);
  });

  it('closes when you pick a page', async () => {
    const { fixture, more, sheet } = await render();
    more.click();
    sheet.querySelector<HTMLAnchorElement>('a[href="/goals"]')!.click();
    await fixture.whenStable();
    expect(sheet.open).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/goals');
    expect(more.getAttribute('aria-expanded')).toBe('false');
  });

  it('marks More as the current tab on those pages, all of Goals included', async () => {
    expect((await render('/goals')).more.classList).toContain('active');
    TestBed.resetTestingModule();
    expect((await render('/achievements')).more.classList).toContain('active');
  });
});

describe('Shell: sections and your menu', () => {
  async function render(url = '/routines') {
    const auth = { user: signal({ id: 'u1', displayName: 'Sam', setupDone: true, tourDone: true }), logout: vi.fn().mockResolvedValue(undefined) };
    const pages = ['dashboard', 'routines', 'routines/:id', 'programs', 'stats', 'exercises', 'records', 'goals', 'challenge', 'achievements', 'mood', 'account', 'login'];
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter(pages.map((path) => ({ path, component: Blank }))),
        {
          provide: MoodService,
          useValue: { todayEntry: signal({ date: '2026-12-22', score: 5, note: null, updatedAt: '' }), promptDismissed: signal(false), loadToday: vi.fn().mockResolvedValue(undefined) },
        },
        { provide: AuthService, useValue: auth },
        { provide: AchievementService, useValue: fakeAchievements() },
        { provide: GarminSync, useValue: fakeGarmin() },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const go = async (to: string) => {
      await router.navigateByUrl(to);
      await fixture.whenStable();
    };
    const texts = (selector: string) => [...el.querySelectorAll(selector)].map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
    return { fixture, el, router, auth, go, texts };
  }

  it('has five places in the top bar, and the active one follows its pages', async () => {
    const { texts, go, el } = await render('/records');
    expect(texts('.top-nav a')).toEqual(['Home', 'Train', 'Progress', 'Goals', 'Mood']);
    expect(texts('.top-nav a.active')).toEqual(['Progress']);
    expect(el.querySelectorAll('main').length).toBe(1); // one page at a time
    expect(el.querySelectorAll('router-outlet').length).toBe(1);

    await go('/challenge');
    expect(texts('.top-nav a.active')).toEqual(['Goals']);
    await go('/routines/r1');
    expect(texts('.top-nav a.active')).toEqual(['Train']);
    expect(el.querySelector('.section-tabs')).toBeNull(); // not on an editor
  });

  it("shows a section's pages as tabs, and opens the section on the tab you were last on", async () => {
    const { texts, go, el } = await render('/stats?date=2026-12-01');
    expect(texts('.section-tabs a')).toEqual(['Overview', 'Exercises', 'Records']);
    expect(texts('.section-tabs a.active')).toEqual(['Overview']);
    expect(el.querySelector('.section-tabs a.active')?.getAttribute('aria-current')).toBe('page');

    await go('/records');
    await go('/goals');
    expect(texts('.section-tabs a')).toEqual(['Weekly goals', 'Challenge', 'Achievements']);
    const progress = [...el.querySelectorAll<HTMLAnchorElement>('.top-nav a')].find((a) => a.textContent?.trim() === 'Progress')!;
    expect(progress.getAttribute('href')).toBe('/records');
    expect(el.querySelector('.tab-bar a[href="/records"]')?.textContent).toContain('Progress');
  });

  it('keeps Profile, Appearance, the theme and Log out under your picture', async () => {
    const { fixture, el, auth, router } = await render('/routines');
    const avatar = el.querySelector<HTMLButtonElement>('.user-menu .avatar')!;
    expect(el.querySelector('.menu')).toBeNull();

    avatar.click();
    await fixture.whenStable();
    expect(avatar.getAttribute('aria-expanded')).toBe('true');
    const items = [...el.querySelectorAll<HTMLElement>('.menu a, .menu button')];
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Profile', 'Appearance', expect.stringMatching(/^(Dark|Light) theme$/), 'Log out']);
    expect(items[1].getAttribute('href')).toBe('/account#appearance');

    // Esc closes it, and so does a click elsewhere.
    el.querySelector('.user-menu')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(el.querySelector('.menu')).toBeNull();
    avatar.click();
    await fixture.whenStable();
    document.body.click();
    await fixture.whenStable();
    expect(el.querySelector('.menu')).toBeNull();

    avatar.click();
    await fixture.whenStable();
    [...el.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.trim() === 'Log out')!.click();
    await fixture.whenStable();
    expect(auth.logout).toHaveBeenCalled();
    expect(router.url).toBe('/login');
  });
});

describe('Shell: feature tour', () => {
  beforeAll(() => {
    // The test DOM has no <dialog> methods.
    const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
    proto.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  });

  async function render(tourDone: boolean | undefined) {
    const auth = {
      user: signal({ id: 'u1', displayName: 'Sam', setupDone: true, tourDone }),
      logout: vi.fn(),
      finishTour: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter([
          { path: 'routines', component: Blank },
          { path: 'workouts/new', component: Blank },
        ]),
        {
          provide: MoodService,
          useValue: { todayEntry: signal(null), promptDismissed: signal(false), loadToday: vi.fn().mockResolvedValue(undefined) },
        },
        { provide: AuthService, useValue: auth },
        { provide: AchievementService, useValue: fakeAchievements() },
        { provide: GarminSync, useValue: fakeGarmin() },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/routines');
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
      await fixture.whenStable();
    };
    const button = (text: string) => [...el.querySelectorAll<HTMLButtonElement>('.tour button')].find((b) => b.textContent?.trim() === text)!;
    return { el, auth, router, settle, button };
  }

  it('shows the tour once, before the mood question', async () => {
    const { el } = await render(false);
    expect(el.querySelector('app-tour dialog')?.hasAttribute('open')).toBe(true);
    expect(el.querySelector('#tour-title')?.textContent).toBe('Welcome to FitTrack');
    expect(el.querySelector('app-mood-prompt')).toBeNull();
  });

  it('is not shown once done', async () => {
    const { el } = await render(true);
    expect(el.querySelector('app-tour')).toBeNull();
    expect(el.querySelector('app-mood-prompt')).toBeTruthy();
  });

  it('goes forward and back, and can be skipped on any step', async () => {
    const { el, auth, settle, button } = await render(false);
    button('Show me').click();
    await settle();
    expect(el.querySelector('#tour-title')?.textContent).toBe('Log a workout');
    expect(el.querySelector('.where')?.textContent).toContain('Find it:');
    button('Next').click();
    await settle();
    button('Back').click();
    await settle();
    expect(el.querySelector('.count')?.textContent).toBe('2 of 11');

    button('Skip tour').click();
    await settle();
    expect(el.querySelector('app-tour')).toBeNull();
    expect(auth.finishTour).toHaveBeenCalledOnce();
    expect(el.querySelector('app-mood-prompt')).toBeTruthy(); // the daily question can come now
  });

  it('ends with a way to log the first workout', async () => {
    const { el, auth, router, settle, button } = await render(false);
    for (let i = 0; i < 10; i++) {
      el.querySelector<HTMLButtonElement>('.tour .btn.primary')!.click();
      await settle();
    }
    expect(el.querySelector('#tour-title')?.textContent).toBe("You're all set");
    expect(button('Skip tour')).toBeUndefined(); // nothing left to skip

    button('Log a workout').click();
    await settle();
    expect(router.url).toBe('/workouts/new');
    expect(auth.finishTour).toHaveBeenCalledOnce();
  });

  it('Esc skips it too', async () => {
    const { el, auth, settle } = await render(false);
    el.querySelector('app-tour dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    await settle();
    expect(el.querySelector('app-tour')).toBeNull();
    expect(auth.finishTour).toHaveBeenCalledOnce();
  });
});

describe('Shell: achievement banner', () => {
  const unlocked = [
    { key: 'Workouts:10', metric: 'Workouts', target: 10, value: 10, achievedOn: '2026-12-22', isNew: true },
    { key: 'Workouts:1', metric: 'Workouts', target: 1, value: 10, achievedOn: '2026-11-02', isNew: true },
  ] as const;

  async function render({ tourDone = true, moodLogged = true, url = '/routines', news = null as GarminSynced | null } = {}) {
    const garmin = fakeGarmin(news);
    const achievements = { ...fakeAchievements(), unlocked: signal([...unlocked]) };
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter([
          { path: 'routines', component: Blank },
          { path: 'achievements', component: Blank },
          { path: 'garmin', component: Blank },
        ]),
        {
          provide: MoodService,
          useValue: {
            todayEntry: signal(moodLogged ? { date: '2026-12-22', score: 4, note: null, updatedAt: '' } : null),
            promptDismissed: signal(false),
            loadToday: vi.fn().mockResolvedValue(undefined),
          },
        },
        { provide: AuthService, useValue: { user: signal({ id: 'u1', displayName: 'Sam', tourDone }), logout: vi.fn(), finishTour: vi.fn() } },
        { provide: AchievementService, useValue: achievements },
        { provide: GarminSync, useValue: garmin },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    await fixture.whenStable();
    return { el: fixture.nativeElement as HTMLElement, achievements, garmin, fixture, router };
  }

  it('celebrates what was just reached, and looks again after each page change', async () => {
    const { el, achievements, router, fixture } = await render();
    expect(el.querySelector('app-achievement-toast .kicker')?.textContent).toBe('2 achievements unlocked');
    expect(el.querySelector('app-achievement-toast .name')?.textContent).toBe('10 workouts and 1 more');
    const checks = achievements.check.mock.calls.length;
    expect(checks).toBeGreaterThan(0);

    await router.navigateByUrl('/routines?again=1');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(achievements.check.mock.calls.length).toBeGreaterThan(checks);
  });

  it('marks them seen when closed', async () => {
    const { el, achievements } = await render();
    el.querySelector<HTMLButtonElement>('app-achievement-toast .btn.icon')!.click();
    expect(achievements.markSeen).toHaveBeenCalledWith(['Workouts:10', 'Workouts:1']);
  });

  it('waits for the tour and the mood question, and stays off the achievements page', async () => {
    expect((await render({ tourDone: false })).el.querySelector('app-achievement-toast')).toBeNull();
    TestBed.resetTestingModule();
    expect((await render({ moodLogged: false })).el.querySelector('app-achievement-toast')).toBeNull();
    TestBed.resetTestingModule();
    expect((await render({ url: '/achievements' })).el.querySelector('app-achievement-toast')).toBeNull();
  });

  it('says what came in from Garmin first, and then celebrates', async () => {
    const { el, garmin, fixture } = await render({ news: { imported: [{ id: 'w1', name: 'Morning run' }], waiting: 0, refused: false } });
    expect(garmin.run).toHaveBeenCalledOnce();
    expect(el.querySelector('app-garmin-toast .name')?.textContent).toBe('Morning run');
    expect(el.querySelector('app-garmin-toast a')?.getAttribute('href')).toBe('/workouts/w1');
    expect(el.querySelector('app-achievement-toast')).toBeNull();
    el.querySelector<HTMLButtonElement>('app-garmin-toast .btn.icon')!.click();
    await fixture.whenStable();
    expect(el.querySelector('app-garmin-toast')).toBeNull();
    expect(el.querySelector('app-achievement-toast')).not.toBeNull();
  });

  it.each([
    [{ imported: [], waiting: 1, refused: false }, 'Did you log this run?'],
    [{ imported: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], waiting: 1, refused: false }, '2 runs, 1 to check'],
    [{ imported: [], waiting: 0, refused: true }, 'Your key may have expired'],
  ])('sends you to the Garmin page when there is something to do there', async (news, text) => {
    const { el } = await render({ news });
    expect(el.querySelector('app-garmin-toast .name')?.textContent).toBe(text);
    expect(el.querySelector('app-garmin-toast a')?.getAttribute('href')).toBe('/garmin');
  });

  it('leaves it to the Garmin page when you are there', async () => {
    const { el, garmin } = await render({ url: '/garmin', news: { imported: [], waiting: 1, refused: false } });
    expect(el.querySelector('app-garmin-toast')).toBeNull();
    expect(garmin.news()).toBeNull();
  });
});
