import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ActiveProgram, ProgramDayContext, ProgramSummary } from './program.models';

@Injectable({ providedIn: 'root' })
export class ProgramsService {
  private readonly http = inject(HttpClient);

  /** Reads the file in the browser and sends its text. */
  async import(file: File): Promise<ProgramSummary> {
    const content = await file.text();
    return firstValueFrom(this.http.post<ProgramSummary>('/api/programs/import', { fileName: file.name, content }));
  }

  start(id: string): Promise<ActiveProgram> {
    return firstValueFrom(this.http.post<ActiveProgram>(`/api/programs/${id}/start`, null));
  }

  stop(): Promise<void> {
    return firstValueFrom(this.http.delete<void>('/api/programs/active'));
  }

  delete(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/programs/${id}`));
  }

  day(dayId: string): Promise<ProgramDayContext> {
    return firstValueFrom(this.http.get<ProgramDayContext>(`/api/programs/days/${dayId}`));
  }
}
