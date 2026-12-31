import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AchievementService } from '../achievements/achievement.service';
import { GarminSync, reloadAfterImport } from './garmin-sync.service';

describe('GarminSync', () => {
  const check = vi.fn();
  let sync: GarminSync;
  let http: HttpTestingController;
  const request = () => http.expectOne((r) => r.method === 'POST' && r.url.startsWith('/api/garmin/sync?today='));

  beforeEach(() => {
    check.mockReset();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AchievementService, useValue: { check } }],
    });
    sync = TestBed.inject(GarminSync);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('tells what came in, and has pages load again', async () => {
    const page = { reload: vi.fn() };
    TestBed.runInInjectionContext(() => reloadAfterImport(page));
    TestBed.tick();
    const done = sync.run();
    const news = { imported: [{ id: 'w1', name: 'Run' }], waiting: 0, refused: false };
    request().flush(news);
    await done;
    TestBed.tick();
    expect(sync.news()).toEqual(news);
    expect(page.reload).toHaveBeenCalledOnce();
    expect(check).toHaveBeenCalledOnce();
  });

  it('says nothing when nothing happened, or when it failed', async () => {
    let done = sync.run();
    request().flush({ imported: [], waiting: 0, refused: false });
    await done;
    done = sync.run();
    request().flush(null, { status: 502, statusText: 'Bad Gateway' });
    await done;
    expect(sync.news()).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it('asks again when you come back after a while, and ignores an answer that is too late', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
    const first = sync.run();
    const slow = request();
    sync.resume(); // too soon
    http.expectNone(() => true);
    now.mockReturnValue(1_000_000_000 + 15 * 60_000);
    sync.resume();
    request().flush({ imported: [], waiting: 0, refused: false });
    slow.flush({ imported: [], waiting: 2, refused: false });
    await Promise.all([first, sync.finished]);
    expect(sync.news()).toBeNull();
  });
});
