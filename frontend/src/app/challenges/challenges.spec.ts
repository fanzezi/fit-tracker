import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { achievementDescription, achievementGroup, achievementIcon, achievementTitle } from '../achievements/achievement.models';
import { AchievementService } from '../achievements/achievement.service';
import { ConfirmService } from '../shared/confirm/confirm.service';
import { units } from '../shared/units';
import { ChallengeCard } from './challenge-card';
import { Challenge, ChallengesState, amountOf, challengeProgressText, monthName, paceOf } from './challenge.models';

afterEach(() => {
  units.set({ weight: 'Kg', distance: 'Km' });
  vi.restoreAllMocks();
});

const challenge = (c: Partial<Challenge>): Challenge => ({
  month: '2026-12-01',
  metric: 'Workouts',
  target: 12,
  value: 0,
  completedOn: null,
  ...c,
});

describe('challenge names', () => {
  it('says how much, in the chosen units', () => {
    expect(amountOf('Workouts', 1)).toBe('1 workout');
    expect(amountOf('ActiveDays', 15)).toBe('15 active days');
    expect(amountOf('Minutes', 300)).toBe('5 hours');
    expect(amountOf('Minutes', 90)).toBe('90 minutes');
    expect(amountOf('VolumeKg', 20_000)).toBe('20K kg');
    expect(challengeProgressText(challenge({ value: 5 }))).toBe('5 of 12 workouts');
    expect(challengeProgressText(challenge({ metric: 'Minutes', target: 600, value: 135 }))).toBe('2.3 of 10 hours');
    expect(monthName('2026-12-01')).toBe('December');

    units.set({ weight: 'Lb', distance: 'Mi' });
    expect(amountOf('DistanceKm', 50)).toBe('31.1 mi');
    expect(challengeProgressText(challenge({ metric: 'DistanceKm', target: 50, value: 20 }))).toBe('12.4 of 31.1 mi');
  });

  it('names a completed challenge as an achievement', () => {
    const done = { metric: 'Challenge' as const, target: 12, month: '2026-11-01', challenge: 'Workouts' as const };
    expect(achievementTitle(done)).toBe('November challenge');
    expect(achievementDescription(done)).toBe('Work out: 12 workouts, done.');
    expect(achievementIcon(done)).toBe('flag');
    expect(achievementGroup(done)).toBe('Monthly');
  });
});

describe('paceOf', () => {
  // 22 December: 22 of 31 days gone, 9 left after today.
  it('is behind when below an even pace, and says what it takes', () => {
    expect(paceOf(challenge({ value: 5 }), '2026-12-22', 31)).toEqual({
      percent: 41,
      daysLeft: 9,
      state: 'behind',
      behindBy: '4 workouts', // 8.5 expected by now
      perWeek: '5 workouts a week', // 7 to go in 10 days
    });
  });

  it('is on pace at or above it, and done once completed', () => {
    expect(paceOf(challenge({ value: 9 }), '2026-12-22', 31)).toMatchObject({ state: 'ahead', behindBy: null, perWeek: '3 workouts a week' });
    expect(paceOf(challenge({ value: 13, completedOn: '2026-12-20' }), '2026-12-22', 31)).toMatchObject({ state: 'done', percent: 100 });
    expect(paceOf(challenge({ value: 0 }), '2026-12-01', 31).state).toBe('behind');
  });
});

describe('ChallengeCard', () => {
  const state = (s: Partial<ChallengesState>): ChallengesState => ({
    month: '2026-12-01',
    daysInMonth: 31,
    today: '2026-12-05',
    canChangeUntil: '2026-12-07',
    canChange: true,
    current: null,
    suggestions: [
      { metric: 'Workouts', target: 11, basis: 'YourMonths' },
      { metric: 'DistanceKm', target: 55, basis: 'YourMonths' },
      { metric: 'MoodDays', target: 20, basis: 'Starter' },
    ],
    past: [],
    ...s,
  });

  async function render(answer: ChallengesState, showPast = false) {
    const achievements = { check: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({
      imports: [ChallengeCard],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AchievementService, useValue: achievements }],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ChallengeCard);
    fixture.componentRef.setInput('showPast', showPast);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne((r) => r.url.startsWith('/api/challenges?today=')).flush(answer);
    const update = async () => {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await update();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(text))!;
    return { http, el, update, button, achievements };
  }

  it('offers the suggestions until one is picked, then follows it', async () => {
    const { el, http, update, achievements } = await render(state({}));
    expect(el.querySelector('h2')?.textContent).toBe('What will you go for this month?');
    expect(el.textContent).toContain('You can change it until 7 Dec');
    const options = [...el.querySelectorAll('.option')];
    expect(options.map((o) => o.querySelector('strong')?.textContent)).toEqual(['11 workouts', '55 km', '20 days']);
    expect(options[0].textContent).toContain('A step up from your recent pace');
    expect(options[2].textContent).toContain('A good start');

    (options[1] as HTMLButtonElement).click();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url.startsWith('/api/challenges/current?today='));
    expect(put.request.body).toEqual({ metric: 'DistanceKm', target: 55 });
    put.flush(state({ current: challenge({ metric: 'DistanceKm', target: 55, value: 6 }) }));
    await update();

    expect(el.querySelector('h2')?.textContent?.trim()).toContain('Run, walk or ride: 55 km');
    expect(el.querySelector('.numbers strong')?.textContent).toBe('6 of 55 km');
    expect(el.querySelector('.status')?.textContent).toContain('behind pace');
    expect(achievements.check).toHaveBeenCalled();
  });

  it('shows the three best suggestions first, and the rest on request', async () => {
    const six = state({
      suggestions: [
        { metric: 'Workouts', target: 11, basis: 'YourMonths' },
        { metric: 'ActiveDays', target: 10, basis: 'YourMonths' },
        { metric: 'DistanceKm', target: 55, basis: 'YourMonths' },
        { metric: 'Minutes', target: 300, basis: 'YourMonths' },
        { metric: 'VolumeKg', target: 10000, basis: 'Starter' },
        { metric: 'MoodDays', target: 20, basis: 'Starter' },
      ],
    });
    const { el, update, button } = await render(six);
    expect(el.querySelectorAll('.option').length).toBe(3);

    button('More options').click();
    await update();
    expect(el.querySelectorAll('.option').length).toBe(6);
    expect(button('More options')).toBeUndefined();
    expect(button('Set your own')).toBeDefined();
  });

  it('takes your own target, in your units', async () => {
    units.set({ weight: 'Lb', distance: 'Mi' });
    const { el, http, update, button } = await render(state({}));
    button('Set your own').click();
    await update();
    const select = el.querySelector<HTMLSelectElement>('#challenge-metric')!;
    select.value = 'DistanceKm';
    select.dispatchEvent(new Event('change'));
    await update();
    expect(el.querySelector('label[for=challenge-target]')?.textContent).toContain('(mi)');
    const input = el.querySelector<HTMLInputElement>('#challenge-target')!;
    input.value = '20';
    input.dispatchEvent(new Event('input'));
    button('Go for it').click();
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toEqual({ metric: 'DistanceKm', target: 32.19 });
  });

  it('can be changed or removed until the 7th, then only followed', async () => {
    const picked = state({ current: challenge({ value: 2 }) });
    const { el, http, update, button } = await render(picked);
    button('Change').click();
    await update();
    expect(el.querySelector('h2')?.textContent).toBe('Pick again');
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
    button('Remove this month').click();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ title: "Remove this month's challenge?", tone: 'danger' }));
    await new Promise((r) => setTimeout(r)); // the answer
    http.expectOne((r) => r.method === 'DELETE').flush(null);
    await new Promise((r) => setTimeout(r)); // the list reloads
    TestBed.tick();
    http.expectOne((r) => r.url.startsWith('/api/challenges?today=')).flush(state({}));
    await update();
    expect(el.querySelector('h2')?.textContent).toBe('What will you go for this month?');

    TestBed.resetTestingModule();
    const locked = await render(state({ today: '2026-12-20', canChange: false, current: challenge({ value: 2 }) }));
    expect(locked.button('Change')).toBeUndefined();
  });

  it('asks before a late pick, as it is final', async () => {
    const { http, button } = await render(state({ today: '2026-12-20', canChange: false }));
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(false);
    button('11 workouts').click();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ title: 'Go for 11 workouts?', confirmLabel: "Let's go!" }));
    expect(ask.mock.calls[0][0].message).toContain('rest of December');
    await new Promise((r) => setTimeout(r));
    http.expectNone((r) => r.method === 'PUT');

    ask.mockResolvedValue(true);
    button('11 workouts').click();
    await new Promise((r) => setTimeout(r));
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toEqual({ metric: 'Workouts', target: 11 });
  });

  it('celebrates a done challenge and shows earlier months', async () => {
    const { el } = await render(
      state({
        current: challenge({ value: 12, completedOn: '2026-12-18' }),
        past: [
          challenge({ month: '2026-11-01', value: 14, completedOn: '2026-11-27' }),
          challenge({ month: '2026-10-01', metric: 'MoodDays', target: 20, value: 9 }),
        ],
      }),
      true,
    );
    expect(el.querySelector('.status.done')?.textContent).toContain('Done on 18 Dec');
    const months = [...el.querySelectorAll('.past li')];
    expect(months.map((m) => m.querySelector('.past-month')?.textContent)).toEqual(['Nov', 'Oct']);
    expect(months.map((m) => m.classList.contains('done'))).toEqual([true, false]);
  });
});
