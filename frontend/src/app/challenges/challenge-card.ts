import { Icon } from '../shared/icon';
import { HttpClient, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AchievementService } from '../achievements/achievement.service';
import { reloadAfterImport } from '../garmin/garmin-sync.service';
import { localDate } from '../mood/mood.models';
import { problemMessage } from '../profile/measurements/measurement.models';
import { ConfirmService } from '../shared/confirm/confirm.service';
import { DecimalInput } from '../shared/decimal-input';
import { formatShortDate } from '../shared/format';
import {
  CHALLENGE_METRICS,
  CHALLENGE_METRIC_LIST,
  Challenge,
  ChallengeMetric,
  ChallengesState,
  amountOf,
  challengeAmount,
  challengeIcon,
  challengeProgressText,
  monthName,
  paceOf,
} from './challenge.models';

/**
 * This month's challenge: pick one (suggested from your recent months, or your own), then follow it.
 * It can be picked again until the 7th. With `showPast`, earlier months follow as a row of badges.
 */
@Component({
  selector: 'app-challenge-card',
  imports: [Icon, DecimalInput],
  templateUrl: './challenge-card.html',
  styleUrl: './challenge-card.scss',
})
export class ChallengeCard {
  private readonly http = inject(HttpClient);
  private readonly achievements = inject(AchievementService);
  private readonly confirm = inject(ConfirmService);

  readonly showPast = input(false);

  protected readonly state = httpResource<ChallengesState>(() => `/api/challenges?today=${localDate()}`);
  private readonly fresh = reloadAfterImport(this.state);

  /** Picking (again): true while the picker shows over a chosen challenge. */
  protected readonly changing = signal(false);
  /** "Set your own": the metric chosen and the number typed (user's units). */
  protected readonly custom = signal<{ metric: ChallengeMetric; value: number | null } | null>(null);
  protected readonly saving = signal(false);
  /** Only the first few suggestions show at first, to keep the card small. */
  protected readonly allOptions = signal(false);
  protected readonly firstOptions = 3;
  protected readonly error = signal<string | null>(null);

  protected readonly metrics = CHALLENGE_METRIC_LIST;
  protected readonly info = CHALLENGE_METRICS;
  protected readonly amount = challengeAmount;
  protected readonly amountOf = amountOf;
  protected readonly icon = challengeIcon;
  protected readonly progressText = challengeProgressText;
  protected readonly date = (iso: string) => formatShortDate(iso);

  protected readonly month = computed(() => {
    const s = this.state.value();
    return s ? monthName(s.month) : '';
  });

  protected readonly pace = computed(() => {
    const s = this.state.value();
    return s?.current ? paceOf(s.current, s.today, s.daysInMonth) : null;
  });

  /** Days left in the month, today included. */
  protected readonly daysLeft = computed(() => {
    const s = this.state.value();
    return s ? s.daysInMonth - Number(s.today.slice(8, 10)) + 1 : 0;
  });

  protected readonly picking = computed(() => {
    const s = this.state.value();
    return !!s && (!s.current || this.changing());
  });

  protected readonly past = computed(() => (this.state.value()?.past ?? []).slice(0, 12));
  protected readonly pastMonth = (c: Challenge) => monthName(c.month).slice(0, 3);

  protected startChanging(): void {
    this.error.set(null);
    this.custom.set(null);
    this.changing.set(true);
  }

  protected cancel(): void {
    this.changing.set(false);
    this.custom.set(null);
    this.error.set(null);
  }

  protected openCustom(): void {
    const current = this.state.value()?.current;
    const metric = current?.metric ?? 'Workouts';
    this.custom.set({ metric, value: current ? CHALLENGE_METRICS[metric].toInput(current.target) : null });
  }

  protected setCustomMetric(metric: ChallengeMetric): void {
    this.custom.set({ metric, value: null });
  }

  protected setCustomValue(value: number | null): void {
    this.custom.update((c) => c && { ...c, value });
  }

  protected async saveCustom(): Promise<void> {
    const c = this.custom();
    if (!c || c.value === null || !(c.value > 0)) {
      this.error.set('Enter how much.');
      return;
    }
    await this.pick(c.metric, CHALLENGE_METRICS[c.metric].toApi(c.value));
  }

  protected async pick(metric: ChallengeMetric, target: number): Promise<void> {
    const s = this.state.value();
    // After the 7th a pick is final: say so before it is made.
    if (s && !s.canChange) {
      const yes = await this.confirm.ask({
        icon: challengeIcon(metric),
        title: `Go for ${amountOf(metric, target)}?`,
        message: `It's past the 7th, so this is your challenge for the rest of ${monthName(s.month)}. No changing your mind!`,
        confirmLabel: "Let's go!",
        cancelLabel: 'Not yet',
      });
      if (!yes) return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      const updated = await firstValueFrom(
        this.http.put<ChallengesState>(`/api/challenges/current?today=${localDate()}`, { metric, target }),
      );
      this.state.set(updated);
      this.cancel();
      void this.achievements.check(); // already done, if picked late
    } catch (err) {
      this.error.set(problemMessage(err, "Couldn't save the challenge. Try again."));
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const yes = await this.confirm.ask({
      icon: 'trash',
      title: "Remove this month's challenge?",
      message: `You can pick a new one until ${this.date(this.state.value()?.canChangeUntil ?? '')}.`,
      confirmLabel: 'Remove',
      cancelLabel: 'Keep it',
      tone: 'danger',
    });
    if (!yes) return;
    this.saving.set(true);
    try {
      await firstValueFrom(this.http.delete(`/api/challenges/current?today=${localDate()}`));
      this.cancel();
      this.state.reload();
    } catch (err) {
      this.error.set(problemMessage(err, "Couldn't remove the challenge. Try again."));
    } finally {
      this.saving.set(false);
    }
  }
}
