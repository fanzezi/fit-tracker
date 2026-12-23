import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { units } from '../shared/units';
import {
  Achievement,
  achievementDescription,
  achievementIcon,
  achievementPercent,
  achievementProgress,
  achievementTitle,
  nextUp,
  unlockedNewestFirst,
} from './achievement.models';
import { AchievementService } from './achievement.service';
import { AchievementsPage } from './achievements-page/achievements-page';
import { AchievementsPreview } from './achievements-preview';

const tick = () => new Promise((r) => setTimeout(r));

afterEach(() => units.set({ weight: 'Kg', distance: 'Km' }));

const a = (metric: Achievement['metric'], target: number, value: number, achievedOn: string | null = null, isNew = false): Achievement => ({
  key: `${metric}:${target}`,
  metric,
  target,
  value,
  achievedOn,
  isNew,
});

const list: Achievement[] = [
  a('Workouts', 1, 12, '2026-11-02'),
  a('Workouts', 10, 12, '2026-12-15', true),
  a('Workouts', 25, 12),
  a('StreakDays', 3, 4, '2026-12-01'),
  a('StreakDays', 7, 4),
  a('DistanceKm', 10, 2.5),
  a('MoodDays', 1, 0),
  a('Weekends', 1, 0),
];

describe('achievement names', () => {
  it('names each kind, in the chosen units', () => {
    expect(achievementTitle(a('Workouts', 1, 0))).toBe('First workout');
    expect(achievementIcon(a('Workouts', 1, 0))).toBe('sprout');
    expect(achievementTitle(a('DistanceKm', 42.2, 0))).toBe('A marathon in total');
    expect(achievementTitle(a('VolumeKg', 10_000, 0))).toBe('10K kg lifted');
    expect(achievementTitle(a('Weekends', 1, 0))).toBe('Weekend warrior');
    expect(achievementDescription(a('ActiveWeeks', 4, 0))).toBe('Work out at least once a week for 4 weeks in a row.');
    expect(achievementProgress(a('Workouts', 25, 12))).toBe('12 of 25');
    expect(achievementProgress(a('StreakDays', 7, 4))).toBe('best 4 days');

    units.set({ weight: 'Lb', distance: 'Mi' });
    expect(achievementTitle(a('DistanceKm', 100, 0))).toBe('62 mi covered');
    expect(achievementProgress(a('DistanceKm', 10, 2.5))).toBe('1.6 of 6.2 mi');
  });

  it('never fills a locked bar, and sorts what is reached and what is closest', () => {
    expect(achievementPercent(a('Workouts', 10, 9.99))).toBe(99);
    expect(achievementPercent(a('Workouts', 10, 12, '2026-12-01'))).toBe(100);
    expect(unlockedNewestFirst(list).map((x) => x.key)).toEqual(['Workouts:10', 'StreakDays:3', 'Workouts:1']);
    // One per kind, only kinds you've started, closest first.
    expect(nextUp(list, 5).map((x) => x.key)).toEqual(['StreakDays:7', 'Workouts:25', 'DistanceKm:10']);
  });
});

describe('AchievementService', () => {
  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    return { service: TestBed.inject(AchievementService), http: TestBed.inject(HttpTestingController) };
  }

  it('keeps the new ones, newest first, until they are marked seen', async () => {
    const { service, http } = setup();
    const checking = service.check();
    http.expectOne((r) => r.url.startsWith('/api/achievements?today=')).flush([
      a('Workouts', 1, 1, '2026-12-20', true),
      a('MoodDays', 1, 1, '2026-12-21', true),
      a('Workouts', 10, 1),
    ]);
    await checking;
    expect(service.unlocked().map((x) => x.key)).toEqual(['MoodDays:1', 'Workouts:1']);

    const seen = service.markSeen(['MoodDays:1', 'Workouts:1']);
    expect(service.unlocked()).toEqual([]);
    const post = http.expectOne('/api/achievements/seen');
    expect(post.request.body).toEqual({ keys: ['MoodDays:1', 'Workouts:1'] });
    post.flush(null);
    await seen;
  });

  it('runs one check at a time, and one more if asked meanwhile', async () => {
    const { service, http } = setup();
    const first = service.check();
    void service.check();
    void service.check();
    http.expectOne((r) => r.url.startsWith('/api/achievements')).flush([]);
    await tick();
    http.expectOne((r) => r.url.startsWith('/api/achievements')).flush([a('Workouts', 1, 1, '2026-12-22', true)]);
    await first;
    http.verify();
    expect(service.unlocked()).toHaveLength(1);
  });

  it('stays quiet when the check fails', async () => {
    const { service, http } = setup();
    const checking = service.check();
    http.expectOne((r) => r.url.startsWith('/api/achievements')).flush('down', { status: 500, statusText: 'Error' });
    await expect(checking).resolves.toBeUndefined();
    expect(service.unlocked()).toEqual([]);
  });
});

describe('AchievementsPage', () => {
  async function render() {
    TestBed.configureTestingModule({
      imports: [AchievementsPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AchievementsPage);
    fixture.detectChanges();
    await tick();
    http.expectOne((r) => r.url.startsWith('/api/achievements?today=')).flush(list);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, el: fixture.nativeElement as HTMLElement };
  }

  it('shows every group with what is unlocked, what is new, and progress on the rest', async () => {
    const { el, http } = await render();
    expect(el.querySelector('.summary p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('3 of 8 unlocked');
    expect([...el.querySelectorAll('.group h2')].map((h) => h.textContent)).toEqual(['Milestones', 'Consistency', 'Wellbeing']);

    const first = el.querySelector('.group .achievement')!;
    expect(first.classList).toContain('unlocked');
    const fresh = el.querySelector('.achievement.fresh')!;
    expect(fresh.querySelector('h3')?.textContent).toContain('10 workouts');
    expect(fresh.querySelector('.new')?.textContent).toBe('New');
    const locked = [...el.querySelectorAll('.achievement:not(.unlocked)')].find((li) => li.textContent?.includes('25 workouts'))!;
    expect(locked.querySelector('.when')?.textContent).toBe('12 of 25');
    expect(locked.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('48');

    // Looking at the page counts as seeing the new ones.
    expect(http.expectOne('/api/achievements/seen').request.body).toEqual({ keys: ['Workouts:10'] });
  });

  it('can show only unlocked or only locked ones', async () => {
    const { el, fixture } = await render();
    const chip = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('.chip')].find((b) => b.textContent?.trim() === label)!;
    chip('Unlocked').click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.achievement')).toHaveLength(3);
    expect(el.querySelectorAll('.achievement:not(.unlocked)')).toHaveLength(0);
    chip('Locked').click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.achievement')).toHaveLength(5);
    expect(chip('Locked').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('AchievementsPreview', () => {
  it('shows the latest, the closest, and a link to all of them', async () => {
    TestBed.configureTestingModule({
      imports: [AchievementsPreview],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AchievementsPreview);
    fixture.detectChanges();
    await tick();
    http.expectOne((r) => r.url.startsWith('/api/achievements?today=')).flush(list);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.head .muted')?.textContent).toBe('3 of 8');
    expect([...el.querySelectorAll('.latest strong')].map((s) => s.textContent)).toEqual(['10 workouts', '3 days in a row', 'First workout']);
    expect([...el.querySelectorAll('.next strong')].map((s) => s.textContent)).toEqual(['7 days in a row', '25 workouts', '10 km covered']);
    expect(el.querySelector('.see-all')?.getAttribute('href')).toBe('/achievements');
    http.expectNone('/api/achievements/seen'); // the profile doesn't count as seeing them
  });
});
