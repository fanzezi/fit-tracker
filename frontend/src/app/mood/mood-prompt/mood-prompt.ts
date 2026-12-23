import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MoodPicker } from '../mood-picker/mood-picker';
import { NOTE_MAX, localDate } from '../mood.models';
import { MoodService } from '../mood.service';

/** The once-a-day "How are you feeling today?" card. The shell decides when to show it. */
@Component({
  selector: 'app-mood-prompt',
  imports: [MoodPicker, FormsModule],
  templateUrl: './mood-prompt.html',
  styleUrl: './mood-prompt.scss',
  host: { '(document:keydown.escape)': 'notNow()' },
})
export class MoodPrompt {
  private readonly mood = inject(MoodService);

  protected readonly score = signal<number | null>(null);
  protected readonly note = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal(false);
  protected readonly noteMax = NOTE_MAX;

  protected async save(): Promise<void> {
    const score = this.score();
    if (score == null) return;

    this.saving.set(true);
    this.error.set(false);
    try {
      // Saving sets todayEntry, which makes the shell hide this prompt.
      await this.mood.save(localDate(), score, this.note().trim() || null);
    } catch {
      this.error.set(true);
    } finally {
      this.saving.set(false);
    }
  }

  protected notNow(): void {
    this.mood.dismissPromptForToday();
  }
}
