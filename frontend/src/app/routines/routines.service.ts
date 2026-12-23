import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RoutineDetail, SaveRoutineRequest } from './routine.models';

/** Calls to /api/routines that change data or load a single routine. The list uses httpResource directly. */
@Injectable({ providedIn: 'root' })
export class RoutinesService {
  private readonly http = inject(HttpClient);

  get(id: string): Promise<RoutineDetail> {
    return firstValueFrom(this.http.get<RoutineDetail>(`/api/routines/${id}`));
  }

  create(request: SaveRoutineRequest): Promise<RoutineDetail> {
    return firstValueFrom(this.http.post<RoutineDetail>('/api/routines', request));
  }

  update(id: string, request: SaveRoutineRequest): Promise<RoutineDetail> {
    return firstValueFrom(this.http.put<RoutineDetail>(`/api/routines/${id}`, request));
  }

  delete(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/routines/${id}`));
  }
}
