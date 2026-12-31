import { HttpClient } from '@angular/common/http';
import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AchievementService } from '../achievements/achievement.service';
import { localDate } from '../mood/mood.models';
import { GarminSynced } from './garmin.models';

/** Coming back to an open app asks Garmin again, but not more often than this. */
const PAUSE_MS = 15 * 60_000;

/** Imports new Garmin runs when the app opens, for whoever turned that on (the API knows who). */
@Injectable({ providedIn: 'root' })
export class GarminSync {
  private readonly http = inject(HttpClient);
  private readonly achievements = inject(AchievementService);

  /** What there is to tell about the last sync; null when nothing happened. */
  readonly news = signal<GarminSynced | null>(null);
  /** Goes up when workouts were imported, so pages know to load again. */
  readonly imports = signal(0);

  /** Done when the current sync is; it never fails. */
  finished: Promise<void> = Promise.resolve();
  private started = 0;
  private latest = 0;

  /** The app opened, or it was just turned on. */
  run(): Promise<void> {
    this.started = Date.now();
    this.news.set(null);
    return (this.finished = this.sync(++this.latest));
  }

  /** The app came back to the front. */
  resume(): void {
    if (Date.now() - this.started >= PAUSE_MS) void this.run();
  }

  private async sync(run: number): Promise<void> {
    try {
      const result = await firstValueFrom(this.http.post<GarminSynced>(`/api/garmin/sync?today=${localDate()}`, null));
      if (run !== this.latest) return; // a newer one is on its way, maybe for someone else
      if (result.imported.length > 0) {
        this.imports.update((n) => n + 1);
        void this.achievements.check();
      }
      if (result.imported.length > 0 || result.waiting > 0 || result.refused) this.news.set(result);
    } catch {
      // No connection, or Garmin is down: the next time will do.
    }
  }
}

/** Loads these again after an import. Call it where you create them. */
export function reloadAfterImport(...resources: { reload(): unknown }[]): void {
  const sync = inject(GarminSync);
  let seen = sync.imports();
  effect(() => {
    const now = sync.imports();
    if (now === seen) return;
    seen = now;
    untracked(() => resources.forEach((r) => r.reload()));
  });
}
