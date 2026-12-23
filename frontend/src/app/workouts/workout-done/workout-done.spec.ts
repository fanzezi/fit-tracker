import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { addDays, localDate } from '../../mood/mood.models';
import { NewRecord } from '../../records/record.models';
import { WorkoutDone } from './workout-done';
import { WorkoutDoneService, WorkoutImpact } from './workout-done.service';

/** Monday of this week, as the server would send it. */
function thisMonday(): string {
  const today = localDate();
  const [y, m, d] = today.split('-').map(Number);
  return addDays(today, -((new Date(y, m - 1, d).getDay() + 6) % 7));
}

describe('WorkoutDone ("Good job!")', () => {
  beforeEach(() => {
    // The test DOM has no <dialog> methods (browsers do): stand-ins that behave the same.
    const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
    proto.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto.close ??= function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    // No waiting for the cheer in tests: the progress shows at once, as with "Reduce animations".
    document.documentElement.dataset['motion'] = 'reduced';
  });

  afterEach(() => {
    delete document.documentElement.dataset['motion'];
  });

  async function render(impact: WorkoutImpact, records: NewRecord[] = []) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const done = TestBed.inject(WorkoutDoneService);
    done.celebrate({ id: 'w1', name: 'Push day', records });
    const fixture = TestBed.createComponent(WorkoutDone);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne(`/api/workouts/w1/impact?today=${localDate()}`).flush(impact);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, done, el, http };
  }

  it('cheers, then shows how far the workout took each goal and the challenge', async () => {
    const { el } = await render({
      goals: [
        { goalId: 'g1', metric: 'Days', type: null, target: 4, weekStart: thisMonday(), before: 2, after: 3, justReached: false, streak: 0 },
        { goalId: 'g2', metric: 'Workouts', type: 'Gym', target: 2, weekStart: thisMonday(), before: 1, after: 2, justReached: true, streak: 3 },
      ],
      challenge: { month: '2026-12-01', metric: 'Workouts', target: 12, before: 7, after: 8, justCompleted: false },
    });

    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(el.querySelector('h2')?.textContent).toBe('Good job!');
    expect(el.querySelector('.sub')?.textContent).toContain('Push day is done.');

    const blocks = [...el.querySelectorAll('.bar-block')];
    expect(blocks.map((b) => b.querySelector('.bar-title')?.textContent)).toEqual([
      'Train 4 days a week',
      'Gym twice a week',
      'December challenge · Work out',
    ]);
    expect(blocks[0].querySelector('.gain')?.textContent).toBe('+1 day');
    expect(blocks[0].querySelector('.amount')?.textContent).toBe('3 of 4 days this week');
    expect(blocks[0].querySelector('.now')?.getAttribute('style')).toContain('width: 75%');
    expect(blocks[0].querySelector('.was')?.getAttribute('style')).toContain('width: 50%');
    expect(blocks[0].querySelector('.win-text')).toBeNull();

    expect(blocks[1].querySelector('.win-text')?.textContent).toContain('Goal reached this week! · 3 weeks in a row');
    expect(blocks[2].querySelector('.amount')?.textContent).toBe('8 of 12 workouts');
    expect(blocks[2].querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('67');
    expect(el.querySelector('.keep-going')).toBeNull();
  });

  it('says "that week" for a workout logged in an earlier week, and the challenge done', async () => {
    const { el } = await render({
      goals: [{ goalId: 'g1', metric: 'Minutes', type: null, target: 90, weekStart: addDays(thisMonday(), -7), before: 60, after: 105, justReached: true, streak: 1 }],
      challenge: { month: '2026-12-01', metric: 'Minutes', target: 600, before: 580, after: 625, justCompleted: true },
    });

    const [goal, challenge] = [...el.querySelectorAll('.bar-block')];
    expect(goal.querySelector('.gain')?.textContent).toBe('+45 min');
    expect(goal.querySelector('.amount')?.textContent).toBe('105 of 90 min that week');
    expect(goal.querySelector('.now')?.getAttribute('style')).toContain('width: 100%');
    expect(goal.querySelector('.win-text')?.textContent?.trim()).toBe('Goal reached!');
    expect(challenge.querySelector('.win-text')?.textContent).toContain('December challenge complete!');
  });

  it('shows new records, and a kind word when nothing else moved', async () => {
    const { el } = await render({ goals: [], challenge: null }, [
      { exercise: 'Bench press', kind: 'HeaviestWeight', value: 65, previous: 62.5 },
    ]);
    expect(el.querySelector('.records h3')?.textContent).toContain('New personal record!');
    expect(el.textContent).toContain('Bench press · Heaviest weight 65 kg (was 62.5 kg)');
    expect(el.querySelector('.keep-going')).toBeNull();
    expect(el.querySelector('a[href="/records"]')).not.toBeNull();

    TestBed.resetTestingModule();
    const plain = await render({ goals: [], challenge: null });
    expect(plain.el.querySelector('.keep-going')?.textContent).toContain('Every workout counts');
    expect(plain.el.querySelector('a[href="/records"]')).toBeNull();
  });

  it('closes with Done and is over', async () => {
    const { el, done, fixture } = await render({ goals: [], challenge: null });
    let closed = false;
    fixture.componentInstance.closed.subscribe(() => (closed = true));

    el.querySelector<HTMLButtonElement>('.btn.primary')!.click();
    await fixture.whenStable();

    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
    expect(done.current()).toBeNull();
    expect(closed).toBe(true);
  });
});
