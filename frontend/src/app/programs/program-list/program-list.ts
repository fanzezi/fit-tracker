import { Icon } from '../../shared/icon';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { FocusService } from '../../workouts/focus.service';
import { ActiveProgram, ProgramSummary, dayTitle } from '../program.models';
import { ProgramDayView } from '../program-day/program-day';
import { ProgramsService } from '../programs.service';

/** /programs: the program you follow (what's next), the library, and CSV import. */
@Component({
  selector: 'app-program-list',
  imports: [Icon, RouterLink, ProgramDayView],
  templateUrl: './program-list.html',
  styleUrl: './program-list.scss',
})
export class ProgramListPage {
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(ProgramsService);
  private readonly focus = inject(FocusService);

  protected readonly programs = httpResource<ProgramSummary[]>(() => '/api/programs');
  /** 204 (following nothing) arrives as null. */
  protected readonly active = httpResource<ActiveProgram | null>(() => '/api/programs/active');

  protected readonly busy = signal(false);
  protected readonly importErrors = signal<string[]>([]);
  protected readonly message = signal<string | null>(null);
  protected readonly dayTitle = dayTitle;

  protected readonly progressPct = computed(() => {
    const a = this.active.value();
    return a && a.totalDays > 0 ? Math.round((a.completedDays / a.totalDays) * 100) : 0;
  });

  private reload(): void {
    this.programs.reload();
    this.active.reload();
  }

  protected async start(program: ProgramSummary): Promise<void> {
    const current = this.active.value();
    if (current && current.programId !== program.id) {
      const yes = await this.confirm.ask({
        icon: 'shuffle',
        title: `Switch to "${program.name}"?`,
        message: `You'll stop following "${current.name}" and start the new one from day 1.`,
        confirmLabel: 'Switch',
      });
      if (!yes) return;
    }
    if (current?.programId === program.id) {
      const yes = await this.confirm.ask({
        icon: 'repeat',
        title: `Start "${program.name}" over?`,
        message: "You'll be back on day 1. Workouts you logged stay in your history.",
        confirmLabel: 'Start over',
      });
      if (!yes) return;
    }
    await this.run(async () => {
      await this.api.start(program.id);
      this.message.set(`You're following ${program.name}. Your first day is below.`);
    });
  }

  protected async stop(): Promise<void> {
    const current = this.active.value();
    if (!current) return;
    const yes = await this.confirm.ask({
      icon: 'stop',
      title: `Stop following "${current.name}"?`,
      message: 'Workouts you logged stay in your history.',
      confirmLabel: 'Stop',
    });
    if (!yes) return;
    await this.run(() => this.api.stop());
  }

  protected async remove(program: ProgramSummary): Promise<void> {
    const yes = await this.confirm.ask({
      icon: 'clipboard',
      title: `Delete "${program.name}"?`,
      message: 'Workouts you logged from it stay in your history.',
      confirmLabel: 'Delete program',
      tone: 'danger',
    });
    if (!yes) return;
    await this.run(() => this.api.delete(program.id));
  }

  protected async import(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // choosing the same file again should import again
    if (!file) return;

    this.importErrors.set([]);
    this.message.set(null);
    this.busy.set(true);
    try {
      const program = await this.api.import(file);
      this.message.set(`Imported "${program.name}": ${program.dayCount} days, ${program.exerciseCount} exercises.`);
      this.programs.reload();
    } catch (err) {
      const errors = err instanceof HttpErrorResponse ? (err.error?.errors?.['content'] as string[] | undefined) : undefined;
      this.importErrors.set(errors ?? ["Couldn't import that file."]);
    } finally {
      this.busy.set(false);
    }
  }

  protected async startNext(dayId: string): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      await this.focus.startAndOpen({ programDayId: dayId });
    } catch {
      this.message.set("Couldn't start the workout. Please try again.");
    } finally {
      this.busy.set(false);
    }
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      await action();
      this.reload();
    } catch {
      this.message.set("Something went wrong. Please try again.");
    } finally {
      this.busy.set(false);
    }
  }
}
