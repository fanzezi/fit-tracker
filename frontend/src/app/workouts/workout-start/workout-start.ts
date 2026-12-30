import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProgramDayView } from '../../programs/program-day/program-day';
import { ActiveProgram, ProgramDetail, dayTitle } from '../../programs/program.models';
import { ROUTINE_TYPES, RoutineSummary } from '../../routines/routine.models';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { Icon } from '../../shared/icon';
import { FocusService } from '../focus.service';
import { OngoingWorkout } from '../workout.models';

/** Routines shown before "Show all". */
const ROUTINES_SHOWN = 5;

/**
 * /workouts/start, behind the + button: continue the workout in progress, start the next day of your program or
 * a routine, or go to the form to log a workout you already did.
 */
@Component({
  selector: 'app-workout-start',
  imports: [Icon, RouterLink, ProgramDayView],
  templateUrl: './workout-start.html',
  styleUrl: './workout-start.scss',
})
export class WorkoutStartPage {
  private readonly confirm = inject(ConfirmService);
  private readonly focus = inject(FocusService);

  /** Null (204) when no workout is in progress. */
  private readonly ongoingResource = httpResource<OngoingWorkout | null>(() => '/api/workouts/live');
  /** Null (204) when you follow no program. */
  protected readonly programResource = httpResource<ActiveProgram | null>(() => '/api/programs/active');
  protected readonly routinesResource = httpResource<RoutineSummary[]>(() => '/api/routines');

  // value() throws after a failed request, hasValue() doesn't.
  protected readonly ongoing = computed(() => (this.ongoingResource.hasValue() ? this.ongoingResource.value() : null));
  protected readonly program = computed(() => (this.programResource.hasValue() ? this.programResource.value() : null));
  /** All days, to pick another one than the next. */
  private readonly daysResource = httpResource<ProgramDetail>(() => {
    const program = this.program();
    return program?.nextDay ? `/api/programs/${program.programId}` : undefined;
  });
  /** The days not done yet. */
  protected readonly openDays = computed(() =>
    this.daysResource.hasValue() ? this.daysResource.value().days.filter((d) => !d.done) : [],
  );
  protected readonly chosenDay = signal<string | null>(null);
  /** The day in the card: the one you chose, or the next in line. */
  protected readonly day = computed(
    () => this.openDays().find((d) => d.id === this.chosenDay()) ?? this.program()?.nextDay ?? null,
  );

  protected readonly routines = computed(() => (this.routinesResource.hasValue() ? this.routinesResource.value() : []));

  /** Wait for all of them, so the buttons don't move while you reach for one. */
  protected readonly loading = computed(
    () =>
      this.ongoingResource.isLoading() ||
      this.programResource.isLoading() ||
      this.daysResource.isLoading() ||
      this.routinesResource.isLoading(),
  );

  /** Only where Garmin is set up; that page is also where you connect yours. Not waited for: it only adds a button at the bottom. */
  private readonly garminResource = httpResource<{ enabled: boolean }>(() => '/api/garmin');
  protected readonly garmin = computed(() => this.garminResource.hasValue() && this.garminResource.value().enabled);

  protected readonly showAll = signal(false);
  protected readonly visibleRoutines = computed(() =>
    this.showAll() ? this.routines() : this.routines().slice(0, ROUTINES_SHOWN),
  );

  protected readonly starting = signal(false);
  protected readonly types = ROUTINE_TYPES;
  protected readonly dayTitle = dayTitle;

  /** Focus mode is for gym routines with exercises; the others can only be logged. */
  protected canStart(routine: RoutineSummary): boolean {
    return !this.ongoing() && routine.type === 'Gym' && routine.itemCount > 0;
  }

  protected async start(from: { programDayId?: string; routineId?: string }): Promise<void> {
    this.starting.set(true);
    try {
      await this.focus.startAndOpen(from);
    } catch {
      this.confirm.tell({ icon: 'alert', title: "Couldn't start the workout", message: 'Please try again.' });
    } finally {
      this.starting.set(false);
    }
  }
}
