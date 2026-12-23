import { MoodFace } from '../mood-face';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { MoodPicker } from '../mood-picker/mood-picker';
import { MoodEntry, NOTE_MAX, addDays, localDate, moodFor, relativeDay } from '../mood.models';
import { MoodService } from '../mood.service';

const HISTORY_DAYS = 30;

@Component({
  selector: 'app-mood-page',
  imports: [MoodFace, MoodPicker, FormsModule, DatePipe],
  templateUrl: './mood-page.html',
  styleUrl: './mood-page.scss',
})
export class MoodPage {
  private readonly confirm = inject(ConfirmService);
  private readonly mood = inject(MoodService);

  protected readonly today = localDate();
  protected readonly noteMax = NOTE_MAX;
  protected readonly moodFor = moodFor;
  protected readonly relativeDay = (date: string) => relativeDay(date, this.today);

  // ---- Editor (one day at a time) ----
  protected readonly date = signal(this.today);
  protected readonly score = signal<number | null>(null);
  protected readonly note = signal('');
  protected readonly existing = signal<MoodEntry | null>(null);
  protected readonly loadingDay = signal(false);
  protected readonly saving = signal(false);
  protected readonly justSaved = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly dirty = computed(() => {
    const e = this.existing();
    return this.score() !== (e?.score ?? null) || this.note().trim() !== (e?.note ?? '');
  });

  // ---- History ----
  private readonly from = addDays(this.today, -(HISTORY_DAYS - 1));

  /** Reading mood.changes() makes the resource reload after every save/delete. */
  protected readonly history = httpResource<MoodEntry[]>(() => {
    this.mood.changes();
    return `/api/mood?from=${this.from}&to=${this.today}`;
  });

  protected readonly entries = computed(() => this.history.value() ?? []);

  /** One cell per day for the last 30 days, oldest first. */
  protected readonly strip = computed(() => {
    const byDate = new Map(this.entries().map((e) => [e.date, e]));
    return Array.from({ length: HISTORY_DAYS }, (_, i) => {
      const date = addDays(this.from, i);
      return { date, entry: byDate.get(date) };
    });
  });

  protected readonly weekAverage = computed(() => {
    const weekStart = addDays(this.today, -6);
    const week = this.entries().filter((e) => e.date >= weekStart);
    if (week.length === 0) return null;
    return week.reduce((sum, e) => sum + e.score, 0) / week.length;
  });

  protected readonly weekAverageMood = computed(() => {
    const avg = this.weekAverage();
    return avg == null ? null : moodFor(Math.round(avg));
  });

  constructor() {
    void this.selectDate(this.today);
  }

  protected async selectDate(date: string): Promise<void> {
    if (!date || date > this.today) return;
    this.date.set(date);
    this.error.set(null);
    this.justSaved.set(false);

    // Use the history list when it's loaded and covers that day; otherwise ask the API.
    const historyCovers = this.history.hasValue() && date >= this.from;
    let entry: MoodEntry | null | undefined = this.entries().find((e) => e.date === date);
    if (!entry && !historyCovers) {
      this.loadingDay.set(true);
      try {
        entry = await this.mood.get(date);
      } catch {
        this.error.set("Couldn't load that day.");
      } finally {
        this.loadingDay.set(false);
      }
    }
    if (this.date() !== date) return; // the user picked another day meanwhile

    this.existing.set(entry ?? null);
    this.score.set(entry?.score ?? null);
    this.note.set(entry?.note ?? '');
  }

  protected async save(): Promise<void> {
    const score = this.score();
    if (score == null) return;

    this.saving.set(true);
    this.error.set(null);
    try {
      const saved = await this.mood.save(this.date(), score, this.note().trim() || null);
      this.existing.set(saved);
      this.note.set(saved.note ?? '');
      this.justSaved.set(true);
    } catch {
      this.error.set("Couldn't save. Please try again.");
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(entry: MoodEntry): Promise<void> {
    const label = this.relativeDay(entry.date) ?? entry.date;
    const yes = await this.confirm.ask({
      icon: 'smile',
      title: `Delete your mood for ${label}?`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!yes) return;

    try {
      await this.mood.delete(entry.date);
      if (entry.date === this.date()) {
        this.existing.set(null);
        this.score.set(null);
        this.note.set('');
        this.justSaved.set(false);
      }
    } catch {
      this.error.set("Couldn't delete. Please try again.");
    }
  }

  protected edit(entry: MoodEntry): void {
    void this.selectDate(entry.date);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
