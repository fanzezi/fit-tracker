import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { localDate } from '../mood/mood.models';
import { Achievement, unlockedNewestFirst } from './achievement.models';

/**
 * Finds achievements reached since the last look, so the app can celebrate them once.
 * The server works them out from your history; it only stores which ones you have seen.
 */
@Injectable({ providedIn: 'root' })
export class AchievementService {
  private readonly http = inject(HttpClient);

  /** Reached but not yet shown, newest first. */
  readonly unlocked = signal<Achievement[]>([]);

  private checking: Promise<void> | null = null;
  private again = false;

  /** Look for new ones. Calls while one is running queue up a single extra check. */
  check(): Promise<void> {
    if (this.checking) {
      this.again = true;
      return this.checking;
    }
    this.checking = (async () => {
      try {
        do {
          this.again = false;
          const all = await this.list();
          this.unlocked.set(unlockedNewestFirst(all.filter((a) => a.isNew)));
        } while (this.again);
      } catch {
        // Not worth bothering anyone over: the next check will try again.
      } finally {
        this.checking = null;
      }
    })();
    return this.checking;
  }

  list(): Promise<Achievement[]> {
    return firstValueFrom(this.http.get<Achievement[]>(`/api/achievements?today=${localDate()}`));
  }

  /** After they were shown: they won't be celebrated again. */
  async markSeen(keys: string[]): Promise<void> {
    this.unlocked.update((list) => list.filter((a) => !keys.includes(a.key)));
    if (keys.length === 0) return;
    await firstValueFrom(this.http.post('/api/achievements/seen', { keys })).catch(() => undefined);
  }
}
