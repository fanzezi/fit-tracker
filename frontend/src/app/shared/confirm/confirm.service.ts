import { IconName } from '../icon';
import { Injectable, signal } from '@angular/core';

/** What to ask. Only the title is required. */
export interface ConfirmOptions {
  title: string;
  message?: string;
  /** The "yes" button. Default "OK". */
  confirmLabel?: string;
  /** The "no" button. Default "Cancel"; null for none (a message with only "OK"). */
  cancelLabel?: string | null;
  /** An icon shown above the title. */
  icon?: IconName;
  /** "danger" for deleting and other things that can't be undone: a red "yes" button. */
  tone?: 'default' | 'danger';
}

export interface ConfirmRequest extends ConfirmOptions {
  resolve: (yes: boolean) => void;
}

/**
 * The app's own "Are you sure?", in place of the browser's confirm(): `if (!(await confirm.ask({ … }))) return;`.
 * The dialog itself is in the shell (ConfirmDialog). Asking again while one is open answers the first with "no".
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly current = signal<ConfirmRequest | null>(null);

  ask(options: ConfirmOptions): Promise<boolean> {
    this.current()?.resolve(false);
    return new Promise<boolean>((resolve) => {
      this.current.set({
        ...options,
        resolve: (yes) => {
          this.current.set(null);
          resolve(yes);
        },
      });
    });
  }

  /** A message with one button, in place of the browser's alert(). Resolves when it is closed. */
  async tell(options: Omit<ConfirmOptions, 'cancelLabel' | 'tone'>): Promise<void> {
    await this.ask({ ...options, cancelLabel: null });
  }
}
