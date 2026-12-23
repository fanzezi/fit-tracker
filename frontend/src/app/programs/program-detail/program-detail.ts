import { Icon } from '../../shared/icon';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Component, computed, inject, input, signal } from '@angular/core';
import { httpResource } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { ProgramDay, ProgramDetail, dayTitle } from '../program.models';
import { ProgramDayView } from '../program-day/program-day';
import { ProgramsService } from '../programs.service';
import { FocusService } from '../../workouts/focus.service';

interface DayRow {
  day: ProgramDay;
  /** Rest days before this one ("Day 4", "Days 4–5"), from gaps in the numbering. */
  restBefore: string | null;
  isNext: boolean;
}

/** /programs/:id: every day of a program, with rest days and (if you follow it) what's done. */
@Component({
  selector: 'app-program-detail',
  imports: [Icon, RouterLink, ProgramDayView],
  templateUrl: './program-detail.html',
  styleUrl: './program-detail.scss',
})
export class ProgramDetailPage {
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(ProgramsService);
  private readonly router = inject(Router);
  private readonly focus = inject(FocusService);

  readonly id = input.required<string>();

  protected readonly program = httpResource<ProgramDetail>(() => `/api/programs/${this.id()}`);
  protected readonly busy = signal(false);
  protected readonly dayTitle = dayTitle;

  protected readonly rows = computed<DayRow[]>(() => {
    const p = this.program.value();
    if (!p) return [];
    const nextId = p.isActive ? p.days.find((d) => !d.done)?.id : undefined;
    return p.days.map((day, i) => {
      const previous = i === 0 ? 0 : p.days[i - 1].dayNumber;
      const from = previous + 1;
      const to = day.dayNumber - 1;
      const restBefore = i === 0 || to < from ? null : from === to ? `Day ${from}` : `Days ${from}–${to}`;
      return { day, restBefore, isNext: day.id === nextId };
    });
  });

  protected readonly restDays = computed(() => {
    const p = this.program.value();
    return p && p.days.length ? p.days[p.days.length - 1].dayNumber - p.days.length : 0;
  });

  protected async start(): Promise<void> {
    const p = this.program.value();
    if (!p) return;
    if (p.isActive) {
      const yes = await this.confirm.ask({
        icon: 'repeat',
        title: `Start "${p.name}" over?`,
        message: "You'll be back on day 1. Workouts you logged stay in your history.",
        confirmLabel: 'Start over',
      });
      if (!yes) return;
    }
    this.busy.set(true);
    try {
      await this.api.start(p.id);
      await this.router.navigateByUrl('/programs');
    } finally {
      this.busy.set(false);
    }
  }

  protected async logDay(dayId: string): Promise<void> {
    this.busy.set(true);
    try {
      await this.focus.startAndOpen({ programDayId: dayId });
    } finally {
      this.busy.set(false);
    }
  }
}
