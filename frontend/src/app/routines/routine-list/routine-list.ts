import { Icon } from '../../shared/icon';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Component, computed, inject, signal } from '@angular/core';
import { FocusService } from '../../workouts/focus.service';
import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { ROUTINE_TYPES, ROUTINE_TYPE_LIST, RoutineSummary, RoutineType } from '../routine.models';

@Component({
  selector: 'app-routine-list',
  imports: [Icon, RouterLink, DatePipe],
  templateUrl: './routine-list.html',
  styleUrl: './routine-list.scss',
})
export class RoutineListPage {
  private readonly confirm = inject(ConfirmService);
  private readonly focus = inject(FocusService);

  protected start(routineId: string): void {
    this.focus
      .startAndOpen({ routineId })
      .catch(() => this.confirm.tell({ icon: 'alert', title: "Couldn't start the workout", message: 'Please try again.' }));
  }

  /** Signal-based HTTP request: loads once, exposes value(), isLoading() and error(). */
  protected readonly routines = httpResource<RoutineSummary[]>(() => '/api/routines');

  protected readonly types = ROUTINE_TYPES;
  protected readonly typeList = ROUTINE_TYPE_LIST;

  /** null = show all types. */
  protected readonly filter = signal<RoutineType | null>(null);

  protected readonly visible = computed(() => {
    const all = this.routines.value() ?? [];
    const type = this.filter();
    return type ? all.filter((r) => r.type === type) : all;
  });

  /** Only offer filter chips for types the user actually has. */
  protected readonly usedTypes = computed(() => {
    const used = new Set((this.routines.value() ?? []).map((r) => r.type));
    return this.typeList.filter((t) => used.has(t.value));
  });

  protected toggleFilter(type: RoutineType): void {
    this.filter.update((current) => (current === type ? null : type));
  }
}
