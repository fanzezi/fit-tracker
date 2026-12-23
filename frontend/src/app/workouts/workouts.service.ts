import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SaveWorkoutRequest, WorkoutDetail } from './workout.models';

@Injectable({ providedIn: 'root' })
export class WorkoutsService {
  private readonly http = inject(HttpClient);

  get(id: string): Promise<WorkoutDetail> {
    return firstValueFrom(this.http.get<WorkoutDetail>(`/api/workouts/${id}`));
  }

  create(request: SaveWorkoutRequest): Promise<WorkoutDetail> {
    return firstValueFrom(this.http.post<WorkoutDetail>('/api/workouts', request));
  }

  update(id: string, request: SaveWorkoutRequest): Promise<WorkoutDetail> {
    return firstValueFrom(this.http.put<WorkoutDetail>(`/api/workouts/${id}`, request));
  }

  delete(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/workouts/${id}`));
  }
}
