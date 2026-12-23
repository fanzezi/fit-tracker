import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RoutineSummary } from '../routine.models';
import { RoutineListPage } from './routine-list';

describe('RoutineListPage', () => {
  let fixture: ComponentFixture<RoutineListPage>;
  let http: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;

  async function render(routines: RoutineSummary[]) {
    TestBed.configureTestingModule({
      imports: [RoutineListPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RoutineListPage);
    fixture.detectChanges();
    TestBed.tick(); // runs httpResource's effect, which sends the request
    // Don't await whenStable() before answering: it waits for the pending request itself.
    http.expectOne('/api/routines').flush(routines);
    await settle();
  }

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  const routine = (id: string, name: string, type: RoutineSummary['type'], itemCount: number): RoutineSummary => ({
    id,
    name,
    type,
    itemCount,
    updatedAt: '2026-12-17T10:00:00Z',
  });

  it('shows an empty state with a create button', async () => {
    await render([]);

    expect(el().textContent).toContain('No routines yet');
    expect(el().querySelector('a[href="/routines/new"]')).toBeTruthy();
  });

  it('lists routines with their exercise counts and links', async () => {
    await render([routine('a', 'Push day', 'Gym', 3), routine('b', 'Sunday 10k', 'Running', 1)]);

    const cards = el().querySelectorAll<HTMLAnchorElement>('a.routine');
    expect(cards.length).toBe(2);
    expect(cards[0].textContent).toContain('Push day');
    expect(cards[0].textContent).toContain('3 exercises');
    expect(cards[1].textContent).toContain('1 exercise');
    expect(cards[0].getAttribute('href')).toBe('/routines/a');
  });

  it('filters by type', async () => {
    await render([routine('a', 'Push day', 'Gym', 3), routine('b', 'Sunday 10k', 'Running', 1)]);

    const runningChip = Array.from(el().querySelectorAll<HTMLButtonElement>('.chip')).find((c) =>
      c.textContent?.includes('Running'),
    )!;
    runningChip.click();
    await settle();

    const names = Array.from(el().querySelectorAll('.routine .name')).map((n) => n.textContent);
    expect(names).toEqual(['Sunday 10k']);
  });
});
