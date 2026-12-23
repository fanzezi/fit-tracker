import { ConfirmService } from '../shared/confirm/confirm.service';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { localDate } from '../mood/mood.models';
import { FocusWorkout, WorkoutDetail } from './workout.models';

/** Focus mode: one workout in progress (kept on the server), logged set by set. */
@Injectable({ providedIn: 'root' })
export class FocusService {
  private readonly confirm = inject(ConfirmService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  get(id: string): Promise<FocusWorkout> {
    return firstValueFrom(this.http.get<FocusWorkout>(`/api/workouts/${id}/focus`));
  }

  save(w: FocusWorkout, currentEntry: number): Promise<FocusWorkout> {
    return firstValueFrom(
      this.http.put<FocusWorkout>(`/api/workouts/${w.id}/focus`, {
        currentEntry,
        notes: w.notes,
        entries: w.entries.map((e) => ({ id: e.id, sets: e.sets })),
      }),
    );
  }

  finish(id: string): Promise<WorkoutDetail> {
    return firstValueFrom(this.http.post<WorkoutDetail>(`/api/workouts/${id}/finish`, { date: localDate() }));
  }

  discard(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/workouts/${id}`));
  }

  /**
   * Starts focus mode from a program day or a routine and opens it. If another workout is
   * already in progress, offers to continue that one instead.
   */
  async startAndOpen(from: { programDayId?: string; routineId?: string }): Promise<void> {
    try {
      const w = await firstValueFrom(
        this.http.post<FocusWorkout>('/api/workouts/live', { ...from, today: localDate() }),
      );
      await this.router.navigate(['/workouts', w.id, 'focus']);
    } catch (err) {
      const ongoingId = err instanceof HttpErrorResponse && err.status === 409 ? (err.error?.workoutId as string | undefined) : undefined;
      if (!ongoingId) throw err;
      const yes = await this.confirm.ask({
        icon: 'play',
        title: 'You have a workout going',
        message: `${(err as HttpErrorResponse).error?.detail ?? ''} Continue that one?`.trim(),
        confirmLabel: 'Continue it',
        cancelLabel: 'Not now',
      });
      if (yes) {
        await this.router.navigate(['/workouts', ongoingId, 'focus']);
      }
    }
  }
}
