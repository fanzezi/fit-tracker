import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MoodEntry, localDate } from './mood.models';

const DISMISS_KEY = 'fittrack.moodPromptDismissedOn';

/**
 * Shared mood state. The daily prompt (in the shell) and the mood page both use it,
 * so saving in one place updates the other.
 */
@Injectable({ providedIn: 'root' })
export class MoodService {
  private readonly http = inject(HttpClient);

  /** undefined = not loaded yet, null = nothing logged today. */
  readonly todayEntry = signal<MoodEntry | null | undefined>(undefined);

  /** Increases on every save/delete, so lists that read it know to reload. */
  readonly changes = signal(0);

  private readonly _promptDismissed = signal(this.readDismissed());
  readonly promptDismissed = this._promptDismissed.asReadonly();

  async loadToday(): Promise<void> {
    this.todayEntry.set(await this.get(localDate()));
  }

  /** The entry for one day, or null if there is none. */
  async get(date: string): Promise<MoodEntry | null> {
    try {
      return await firstValueFrom(this.http.get<MoodEntry>(`/api/mood/${date}`));
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }

  async save(date: string, score: number, note: string | null): Promise<MoodEntry> {
    const entry = await firstValueFrom(this.http.put<MoodEntry>(`/api/mood/${date}`, { score, note }));
    if (date === localDate()) this.todayEntry.set(entry);
    this.changes.update((n) => n + 1);
    return entry;
  }

  async delete(date: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/mood/${date}`));
    if (date === localDate()) this.todayEntry.set(null);
    this.changes.update((n) => n + 1);
  }

  /** "Not now" on the daily prompt: hide it until tomorrow (remembered in this browser). */
  dismissPromptForToday(): void {
    try {
      localStorage.setItem(DISMISS_KEY, localDate());
    } catch {
      // Storage can be unavailable (private mode); then it's hidden for this visit only.
    }
    this._promptDismissed.set(true);
  }

  private readDismissed(): boolean {
    try {
      return localStorage.getItem(DISMISS_KEY) === localDate();
    } catch {
      return false;
    }
  }
}
