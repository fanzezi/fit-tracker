import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AchievementService } from '../achievements/achievement.service';
import { ConfirmService } from '../shared/confirm/confirm.service';
import { GarminActivity } from './garmin.models';
import { GarminSync } from './garmin-sync.service';
import { GarminImportPage } from './garmin-page';

const API = '/api/garmin/activities';

describe('GarminImportPage', () => {
  let fixture: ComponentFixture<GarminImportPage>;
  let http: HttpTestingController;
  const check = vi.fn();
  const sync = { finished: Promise.resolve(), run: vi.fn() };
  const ask = vi.fn();
  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () => [...el().querySelectorAll<HTMLElement>('.row')];
  const button = (text: string, within: HTMLElement = el()) =>
    [...within.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(text));

  const run = (id: string, more: Partial<GarminActivity> = {}): GarminActivity => ({
    id,
    date: '2025-09-07',
    name: `Run ${id}`,
    kind: 'Running',
    type: 'Running',
    distanceKm: 5,
    durationMinutes: 33.62,
    status: 'new',
    workoutId: null,
    canImport: true,
    sameDay: [],
    ...more,
  });

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function start(connected = true) {
    check.mockReset();
    sync.run.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      imports: [GarminImportPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AchievementService, useValue: { check } },
        { provide: GarminSync, useValue: sync },
        { provide: ConfirmService, useValue: { ask } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(GarminImportPage);
    fixture.detectChanges();
    http.expectOne('/api/garmin').flush({ enabled: true, connected, automatic: false });
    await settle();
  }

  async function render(...activities: GarminActivity[]) {
    await start();
    http.expectOne(`${API}?skip=0`).flush({ activities, next: null });
    await settle();
  }

  afterEach(() => http.verify());

  it('imports an activity and links to the workout', async () => {
    await render(run('1'), run('2'));
    expect(rows()[0].textContent).toContain('7 Sept 2025 · Running');
    expect(rows()[0].textContent).toContain('5 km · 33:37 min');

    button('Import', rows()[0])!.click();
    button('Import', rows()[1])!.click(); // one at a time
    const request = http.expectOne(`${API}/1/import`);
    expect(request.request.body).toEqual({ date: '2025-09-07' });
    request.flush({ status: 'imported', workoutId: 'w1' });
    await settle();

    expect(rows()[0].querySelector('a')?.getAttribute('href')).toBe('/workouts/w1');
    expect(rows()[0].querySelector('button')).toBeNull();
    expect(button('Import', rows()[1])).toBeTruthy();
    expect(check).toHaveBeenCalledOnce();
  });

  it('skips an activity, and can undo it', async () => {
    await render(run('1'));
    button('Skip')!.click();
    http.expectOne({ method: 'PUT', url: `${API}/1/skip` }).flush({ status: 'skipped', workoutId: null });
    await settle();
    expect(rows()[0].textContent).toContain('Skipped');

    button('Undo')!.click();
    http.expectOne({ method: 'DELETE', url: `${API}/1` }).flush(null);
    await settle();
    expect(button('Import')).toBeTruthy();
    expect(check).not.toHaveBeenCalled();
  });

  it('asks whether it is a workout you already logged, which can be only one activity', async () => {
    const sameDay = [{ id: 'w1', name: 'Push day' }];
    await render(run('1', { sameDay }), run('2', { sameDay }), run('3', { date: '2025-09-08' }));
    expect(rows().map((r) => !!r.querySelector('.same-day'))).toEqual([true, true, false]);

    button('Push day', rows()[0])!.click();
    const request = http.expectOne(`${API}/1/link`);
    expect(request.request.body).toEqual({ workoutId: 'w1' });
    request.flush({ status: 'linked', workoutId: 'w1' });
    await settle();
    expect(rows()[0].textContent).toContain('Already logged');
    expect(rows().some((r) => r.querySelector('.same-day'))).toBe(false);

    button('Undo', rows()[0])!.click();
    http.expectOne({ method: 'DELETE', url: `${API}/1` }).flush(null);
    await settle();
    expect(rows().map((r) => !!r.querySelector('.same-day'))).toEqual([true, true, false]);
  });

  it("can't import strength training, and says why", async () => {
    await render(run('1', { type: 'Gym', kind: 'Strength training', canImport: false }));
    expect(button('Import')).toBeUndefined();
    expect(button('Skip')).toBeTruthy();
    expect(el().textContent).toContain("Garmin doesn't give your sets");
  });

  it('shows older ones without repeating any', async () => {
    await start();
    http.expectOne(`${API}?skip=0`).flush({ activities: [run('3'), run('2')], next: 20 });
    await settle();
    button('Show older')!.click();
    http.expectOne(`${API}?skip=20`).flush({ activities: [run('2'), run('1')], next: null });
    await settle();
    expect(rows().map((r) => r.querySelector('.name')?.textContent)).toEqual(['Run 3', 'Run 2', 'Run 1']);
    expect(button('Show older')).toBeUndefined();
  });

  it('says what is wrong at Garmin, and tries again', async () => {
    await start();
    http
      .expectOne(`${API}?skip=0`)
      .flush({ detail: "Garmin doesn't accept your key." }, { status: 502, statusText: 'Bad Gateway' });
    await settle();
    expect(el().querySelector('.alert')?.textContent).toContain("Garmin doesn't accept your key.");
    button('Try again')!.click();
    http.expectOne(`${API}?skip=0`).flush({ activities: [], next: null });
    await settle();
    expect(el().textContent).toContain('no activities');
  });

  it('keeps an activity as it was when saving fails', async () => {
    await render(run('1'));
    button('Import')!.click();
    http.expectOne(`${API}/1/import`).flush(null, { status: 500, statusText: 'Broken' });
    await settle();
    expect(rows()[0].querySelector('.alert')?.textContent).toContain("Couldn't save that");
    expect(button('Import')!.disabled).toBe(false);
  });

  it('turns the automatic import on, and shows what that brought in', async () => {
    await render(run('1'));
    const box = el().querySelector<HTMLInputElement>('[role=switch]')!;
    expect(box.checked).toBe(false);
    box.click();
    const request = http.expectOne((r) => r.method === 'PUT' && r.url.startsWith('/api/garmin/sync?today='));
    expect(request.request.body).toEqual({ automatic: true });
    request.flush(null);
    await settle();
    expect(sync.run).toHaveBeenCalledOnce();
    http.expectOne(`${API}?skip=0`).flush({ activities: [run('1', { status: 'imported', workoutId: 'w1' })], next: null });
    await settle();
    expect(rows()[0].textContent).toContain('Imported');

    box.click();
    http.expectOne((r) => r.method === 'PUT').flush(null, { status: 500, statusText: 'Broken' });
    await settle();
    expect(box.checked).toBe(true);
    expect(el().textContent).toContain("Couldn't save that");
  });

  it('connects with your own key, which then is nowhere on the page', async () => {
    await start(false);
    const box = el().querySelector<HTMLInputElement>('#garmin-key')!;
    expect(box.type).toBe('password');
    expect(el().querySelector('[role=switch]')).toBeNull();
    http.expectNone(() => true); // no list yet

    const type = async (key: string) => {
      box.value = key;
      box.dispatchEvent(new Event('input'));
      await settle();
      button('Connect')!.click();
    };
    await type('wrong');
    http
      .expectOne({ method: 'PUT', url: '/api/garmin/key' })
      .flush({ errors: { key: ["Garmin doesn't accept this key."] } }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(el().querySelector('.error')?.textContent).toContain("doesn't accept this key");

    await type(' my-key ');
    const request = http.expectOne('/api/garmin/key');
    expect(request.request.body).toEqual({ key: 'my-key' });
    request.flush(null);
    await settle();
    http.expectOne(`${API}?skip=0`).flush({ activities: [run('1')], next: null });
    await settle();
    expect(el().querySelector('#garmin-key')).toBeNull();
    expect(rows()).toHaveLength(1);

    button('Use a new key')!.click();
    await settle();
    expect(el().querySelector<HTMLInputElement>('#garmin-key')!.value).toBe('');
  });

  it('asks before disconnecting', async () => {
    await render(run('1'));
    ask.mockResolvedValueOnce(false);
    button('Disconnect')!.click();
    await settle();
    http.expectNone('/api/garmin/key');

    ask.mockResolvedValueOnce(true);
    button('Disconnect')!.click();
    await settle();
    http.expectOne({ method: 'DELETE', url: '/api/garmin/key' }).flush(null);
    await settle();
    expect(rows()).toHaveLength(0);
    expect(el().querySelector('#garmin-key')).not.toBeNull();
  });
});
