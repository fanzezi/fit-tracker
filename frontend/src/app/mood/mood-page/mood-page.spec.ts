import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MoodEntry, addDays, localDate } from '../mood.models';
import { MoodPage } from './mood-page';

describe('MoodPage', () => {
  let fixture: ComponentFixture<MoodPage>;
  let http: HttpTestingController;
  const today = localDate();
  const yesterday = addDays(today, -1);
  const historyUrl = `/api/mood?from=${addDays(today, -29)}&to=${today}`;

  const el = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes(text))!;

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  /**
   * After a save, the history reloads. Let the save's promise finish, then answer that reload.
   * (Awaiting whenStable() first would hang: it waits for the very request we haven't answered.)
   */
  async function answerHistoryReload(history: MoodEntry[]) {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    http.expectOne(historyUrl).flush(history);
    await settle();
  }

  async function render(history: MoodEntry[], todayEntry: MoodEntry | null) {
    TestBed.configureTestingModule({
      imports: [MoodPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MoodPage);
    fixture.detectChanges();
    TestBed.tick();

    // Before history arrives, the page asks for today directly.
    const todayReq = http.expectOne(`/api/mood/${today}`);
    if (todayEntry) todayReq.flush(todayEntry);
    else todayReq.flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne(historyUrl).flush(history);
    await settle();
  }

  afterEach(() => http.verify());

  const entry = (date: string, score: number, note: string | null = null): MoodEntry => ({
    date,
    score,
    note,
    updatedAt: '2026-12-17T08:00:00Z',
  });

  it("shows today's saved mood in the editor", async () => {
    await render([entry(today, 4, 'Good sleep')], entry(today, 4, 'Good sleep'));

    expect(el().querySelector('.editor h2')?.textContent).toContain('Today');
    expect(button('Good').getAttribute('aria-pressed')).toBe('true');
    expect(el().querySelector<HTMLTextAreaElement>('#mood-note')!.value).toBe('Good sleep');
    expect(button('Update').disabled).toBe(true); // nothing changed yet
  });

  it('logs today and reloads the history', async () => {
    await render([], null);
    expect(el().textContent).toContain('No moods logged');

    button('Great').click();
    await fixture.whenStable();
    button('Save').click();

    const put = http.expectOne({ method: 'PUT', url: `/api/mood/${today}` });
    expect(put.request.body).toEqual({ score: 5, note: null });
    put.flush(entry(today, 5));
    await answerHistoryReload([entry(today, 5)]);

    expect(el().textContent).toContain('✓ Saved');
    expect(el().querySelectorAll('.entry').length).toBe(1);
  });

  it('edits an older day from the history list', async () => {
    await render([entry(yesterday, 2, 'Long day')], null);

    el().querySelector<HTMLButtonElement>(`[aria-label="Edit ${yesterday}"]`)!.click();
    await settle();

    expect(el().querySelector('.editor h2')?.textContent).toContain('Yesterday');
    expect(button('Bad').getAttribute('aria-pressed')).toBe('true');

    button('Okay').click();
    await fixture.whenStable();
    button('Update').click();
    const put = http.expectOne({ method: 'PUT', url: `/api/mood/${yesterday}` });
    expect(put.request.body).toEqual({ score: 3, note: 'Long day' });
    put.flush(entry(yesterday, 3, 'Long day'));
    await answerHistoryReload([entry(yesterday, 3, 'Long day')]);

    expect(el().querySelector('.entry')?.textContent).toContain('Okay');
  });

  it('draws one strip cell per day for 30 days', async () => {
    await render([entry(today, 5), entry(yesterday, 1)], entry(today, 5));

    const cells = el().querySelectorAll('.cell');
    expect(cells.length).toBe(30);
    expect(el().querySelectorAll('.cell.empty').length).toBe(28);
    expect(el().querySelector('.average')?.textContent).toContain('3.0');
  });
});
