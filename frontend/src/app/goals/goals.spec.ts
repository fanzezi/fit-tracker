import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ConfirmService } from '../shared/confirm/confirm.service';
import { localDate } from '../mood/mood.models';
import { Goal, goalTitle } from './goal.models';
import { GoalsCard } from './goals-card/goals-card';
import { GoalsPage } from './goals-page/goals-page';

const url = `/api/goals?today=${localDate()}`;

function goal(over: Partial<Goal> = {}): Goal {
  const target = over.target ?? 4;
  const current = { weekStart: '2026-12-21', value: 3, reached: 3 >= target };
  return {
    id: 'g1', metric: 'Days', type: null, target, startDate: '2026-12-01', endDate: null, ended: false,
    status: {
      current, streak: 2, bestStreak: 5, weeksReached: 2, weeksCounted: 3,
      recent: [{ weekStart: '2026-12-07', value: 1, reached: false }, { weekStart: '2026-12-14', value: 4, reached: true }, current],
    },
    ...over,
  };
}

async function render<T>(component: Type<T>, goals: Goal[]) {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  TestBed.tick();
  http.expectOne(url).flush(goals);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const click = (label: string) => {
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!.click();
    fixture.detectChanges();
  };
  const settle = async () => {
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
  };
  return { http, fixture, el, click, settle };
}

describe('goalTitle', () => {
  it.each([
    [{ metric: 'Days', type: null, target: 4 }, 'Train 4 days a week'],
    [{ metric: 'Days', type: 'Yoga', target: 1 }, 'Yoga 1 day a week'],
    [{ metric: 'Workouts', type: 'Gym', target: 3 }, 'Gym 3 times a week'],
    [{ metric: 'Workouts', type: null, target: 2 }, 'Train twice a week'],
    [{ metric: 'DistanceKm', type: 'Running', target: 12.5 }, 'Run 12.5 km a week'],
    [{ metric: 'Minutes', type: null, target: 90 }, 'Train 90 min a week'],
  ] as const)('%o', (g, title) => expect(goalTitle(g)).toBe(title));
});

describe('GoalsCard', () => {
  it('shows progress, what is left and the streak, for running goals only', async () => {
    const { el } = await render(GoalsCard, [goal(), goal({ id: 'g2', target: 3 }), goal({ id: 'g3', ended: true })]);

    const rows = el.querySelectorAll('app-goal-progress');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('3 of 4 days');
    expect(rows[0].textContent).toContain('1 to go');
    expect(rows[0].textContent).toContain('2 weeks');
    expect(rows[0].querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('75');
    expect(rows[1].textContent).toContain('Reached this week');
    expect(el.textContent).toContain('1 of 2 reached');
  });

  it('invites a first goal', async () => {
    const { el } = await render(GoalsCard, []);
    expect(el.querySelector('a.btn')?.getAttribute('href')).toBe('/goals');
  });
});

describe('GoalsPage', () => {
  it('adds a goal and reloads', async () => {
    const { http, el, click, settle } = await render(GoalsPage, []);
    click('New goal');
    click('Distance');
    expect(el.querySelector('.preview')?.textContent).toBe('Cover 15 km a week');
    // Gym and yoga have no distance.
    expect([...el.querySelectorAll('#goal-type option')].map((o) => (o as HTMLOptionElement).value)).toEqual(['', 'Running', 'Other']);

    click('Save goal');
    const post = http.expectOne({ method: 'POST', url });
    expect(post.request.body).toEqual({ metric: 'DistanceKm', type: null, target: 15, endDate: null });
    post.flush(goal());
    await settle();
    http.expectOne(url).flush([goal()]);
  });

  it('fills the form when changing a goal and shows server errors next to the field', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const { http, fixture, el, click, settle } = await render(GoalsPage, [goal({ endDate: '2027-06-01', type: 'Yoga' })]);
    click('Change');
    expect(el.querySelector<HTMLInputElement>('#goal-end')!.value).toBe('2027-06-01');
    expect(el.querySelector('.preview')?.textContent).toBe('Yoga 4 days a week');

    click('Save goal');
    http
      .expectOne((r) => r.method === 'PUT' && r.url.startsWith('/api/goals/g1?'))
      .flush({ errors: { target: ['Enter 1–7 days a week.'] } }, { status: 400, statusText: 'Bad Request' });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('#goal-target-error')?.textContent).toContain('1–7 days');
  });

  it('lists ended goals apart and deletes after confirming', async () => {
    const ended = goal({ id: 'g9', ended: true, endDate: '2026-12-20' });
    ended.status = { ...ended.status, current: null };
    const { http, el, click, settle } = await render(GoalsPage, [ended]);
    expect(el.querySelector('.group-title')?.textContent).toBe('Ended');
    expect(el.textContent).toContain('2 of 3 weeks reached');

    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
    click('Delete');
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete this goal?', tone: 'danger' }));
    await new Promise((r) => setTimeout(r)); // the answer
    http.expectOne({ method: 'DELETE', url: '/api/goals/g9' }).flush(null);
    await settle();
    http.expectOne(url).flush([]);
  });
});
