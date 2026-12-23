import { HttpErrorResponse } from '@angular/common/http';

/**
 * Turns an API 400 ValidationProblem into { "items[0].target.reps": "first message", … },
 * or null if the error is something else.
 */
export function serverErrorMap(err: unknown): Record<string, string> | null {
  if (!(err instanceof HttpErrorResponse) || err.status !== 400 || !err.error?.errors) return null;
  const errors = err.error.errors as Record<string, string[]>;
  return Object.fromEntries(Object.entries(errors).map(([key, messages]) => [key, messages[0]]));
}
