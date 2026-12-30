import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable, firstValueFrom } from 'rxjs';
import { AchievementService } from '../achievements/achievement.service';
import { ROUTINE_TYPES } from '../routines/routine.models';
import { describeValues, formatShortDate } from '../shared/format';
import { localDate } from '../mood/mood.models';
import { ConfirmService } from '../shared/confirm/confirm.service';
import { Icon } from '../shared/icon';
import { GarminSync } from './garmin-sync.service';
import { GarminActivity, GarminPage, GarminResult, GarminSettings } from './garmin.models';

const API = '/api/garmin/activities';

/** /garmin: connect your own Garmin, and then your latest Garmin activities. For each one you choose: import it, say which workout it is, or skip it. */
@Component({
  selector: 'app-garmin-page',
  imports: [FormsModule, Icon, RouterLink],
  templateUrl: './garmin-page.html',
  styleUrls: ['./garmin-page.scss', '../shared/switch.scss'],
})
export class GarminImportPage {
  private readonly http = inject(HttpClient);
  private readonly achievements = inject(AchievementService);
  private readonly sync = inject(GarminSync);
  private readonly confirm = inject(ConfirmService);

  protected readonly activities = signal<GarminActivity[]>([]);
  private readonly next = signal<number | null>(0);
  protected readonly loading = signal(false);
  /** Why the (next) activities didn't load. */
  protected readonly loadError = signal<string | null>(null);

  /** Null while unknown. */
  protected readonly settings = signal<GarminSettings | null>(null);
  /** The form for a key: to connect, or to replace a key that ended. */
  protected readonly replacing = signal(false);
  protected readonly showForm = computed(() => !!this.settings()?.enabled && (!this.settings()?.connected || this.replacing()));
  /** What is typed. Emptied as soon as it is saved: the key stays nowhere in the browser. */
  protected readonly key = signal('');
  protected readonly connecting = signal(false);
  protected readonly keyError = signal<string | null>(null);

  protected readonly hasMore = computed(() => this.next() !== null);
  protected readonly empty = computed(() => !this.loading() && !this.loadError() && this.activities().length === 0);

  /** The activity being saved: one at a time. */
  protected readonly busy = signal<string | null>(null);
  protected readonly saveError = signal<{ id: string; message: string } | null>(null);

  protected readonly types = ROUTINE_TYPES;
  protected readonly describe = describeValues;
  protected readonly shortDate = formatShortDate;
  /** For screen readers: which activity a button is about. */
  protected readonly label = (a: GarminActivity) => `${a.name}, ${formatShortDate(a.date)}`;

  protected readonly switching = signal(false);
  protected readonly switchError = signal(false);

  constructor() {
    void this.start();
  }

  protected async start(): Promise<void> {
    this.loadError.set(null);
    try {
      const settings = await firstValueFrom(this.http.get<GarminSettings>('/api/garmin'));
      // Opened here directly: what the app is importing right now shouldn't show as new.
      if (settings.connected) await this.sync.finished;
      this.settings.set(settings);
      if (settings.connected) await this.load();
    } catch {
      this.loadError.set("Couldn't load your Garmin settings.");
    }
  }

  protected async connect(): Promise<void> {
    const key = this.key().trim();
    if (!key || this.connecting()) return;
    this.connecting.set(true);
    this.keyError.set(null);
    try {
      await firstValueFrom(this.http.put('/api/garmin/key', { key }));
      this.key.set('');
      this.replacing.set(false);
      this.settings.update((s) => s && { ...s, connected: true });
      await this.reload();
    } catch (err) {
      const wrong = err instanceof HttpErrorResponse ? err.error?.errors?.key?.[0] : null;
      this.keyError.set(typeof wrong === 'string' ? wrong : messageOf(err, "Couldn't connect. Please try again."));
    } finally {
      this.connecting.set(false);
    }
  }

  protected async disconnect(): Promise<void> {
    const yes = await this.confirm.ask({
      title: 'Disconnect Garmin?',
      message: 'FitTrack deletes your key and stops importing. The workouts you imported stay.',
      confirmLabel: 'Disconnect',
      tone: 'danger',
    });
    if (!yes) return;
    this.switchError.set(false);
    try {
      await firstValueFrom(this.http.delete('/api/garmin/key'));
      this.settings.update((s) => s && { ...s, connected: false, automatic: false });
      this.activities.set([]);
      this.loadError.set(null);
    } catch {
      this.switchError.set(true);
    }
  }

  protected replaceKey(): void {
    this.keyError.set(null);
    this.replacing.set(true);
  }

  protected cancelReplacing(): void {
    this.key.set('');
    this.replacing.set(false);
  }

  /** Turning it on starts today, so a run you did today comes in at once. */
  protected async setAutomatic(box: HTMLInputElement): Promise<void> {
    const automatic = box.checked;
    this.switching.set(true);
    this.switchError.set(false);
    try {
      await firstValueFrom(this.http.put(`/api/garmin/sync?today=${localDate()}`, { automatic }));
      this.settings.update((s) => s && { ...s, automatic });
      if (automatic) {
        await this.sync.run();
        if (this.activities().some((a) => a.status === 'new')) await this.reload();
      }
    } catch {
      box.checked = !automatic;
      this.switchError.set(true);
    } finally {
      this.switching.set(false);
    }
  }

  private async reload(): Promise<void> {
    this.activities.set([]);
    this.next.set(0);
    await this.load();
  }

  protected async load(): Promise<void> {
    const skip = this.next();
    if (skip === null || this.loading()) return;
    this.loading.set(true);
    this.loadError.set(null);
    try {
      const page = await firstValueFrom(this.http.get<GarminPage>(`${API}?skip=${skip}`));
      // A new activity at Garmin moves the rest down, so the next page can start with one we already have.
      const known = new Set(this.activities().map((a) => a.id));
      this.activities.update((list) => [...list, ...page.activities.filter((a) => !known.has(a.id))]);
      this.next.set(page.next);
    } catch (err) {
      this.loadError.set(messageOf(err, "Couldn't load your activities."));
    } finally {
      this.loading.set(false);
    }
  }

  protected import(activity: GarminActivity): Promise<void> {
    return this.save(activity, this.http.post<GarminResult>(`${API}/${activity.id}/import`, { date: activity.date }));
  }

  protected link(activity: GarminActivity, workoutId: string): Promise<void> {
    return this.save(activity, this.http.post<GarminResult>(`${API}/${activity.id}/link`, { workoutId }));
  }

  protected skip(activity: GarminActivity): Promise<void> {
    return this.save(activity, this.http.put<GarminResult>(`${API}/${activity.id}/skip`, null));
  }

  protected undo(activity: GarminActivity): Promise<void> {
    return this.save(activity, this.http.delete<null>(`${API}/${activity.id}`));
  }

  private async save(activity: GarminActivity, request: Observable<GarminResult | null>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(activity.id);
    this.saveError.set(null);
    try {
      const result = (await firstValueFrom(request)) ?? { status: 'new', workoutId: null };
      this.activities.update((list) => list.map((a) => afterSaving(a, activity, result)));
      if (result.status === 'imported') void this.achievements.check();
    } catch (err) {
      this.saveError.set({ id: activity.id, message: messageOf(err, "Couldn't save that. Please try again.") });
    } finally {
      this.busy.set(null);
    }
  }
}

/** The list after saving: a workout belongs to one activity, so linking takes it from the others and undoing gives it back. */
function afterSaving(a: GarminActivity, saved: GarminActivity, result: GarminResult): GarminActivity {
  if (a.id === saved.id) return { ...a, ...result };
  if (a.date !== saved.date) return a;
  if (result.status === 'linked') return { ...a, sameDay: a.sameDay.filter((w) => w.id !== result.workoutId) };
  const freed = saved.status === 'linked' ? saved.sameDay.filter((w) => w.id === saved.workoutId) : [];
  return { ...a, sameDay: [...a.sameDay, ...freed] };
}

/** What the API says is wrong at Garmin's side, or else the general message. */
function messageOf(err: unknown, otherwise: string): string {
  const detail = err instanceof HttpErrorResponse ? err.error?.detail : null;
  return typeof detail === 'string' && detail ? detail : otherwise;
}
