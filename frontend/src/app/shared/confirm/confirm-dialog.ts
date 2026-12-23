import { Icon } from '../icon';
import { Component, ElementRef, afterNextRender, inject, viewChild } from '@angular/core';
import { ConfirmService } from './confirm.service';

/**
 * Shows ConfirmService's question as a modal dialog. Esc, the dimmed area or the "no" button answer no.
 * Focus starts on the "no" button for dangerous questions, on "yes" otherwise.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [Icon],
  template: `
    @if (confirm.current(); as q) {
      <dialog
        #dialog
        class="confirm"
        [class.danger]="q.tone === 'danger'"
        role="alertdialog"
        aria-labelledby="confirm-title"
        [attr.aria-describedby]="q.message ? 'confirm-message' : null"
        (cancel)="$event.preventDefault(); answer(false)"
        (click)="onDialogClick($event)"
      >
        @if (q.icon) {
          <span class="icon" aria-hidden="true"><app-icon [name]="q.icon" /></span>
        }
        <h2 id="confirm-title">{{ q.title }}</h2>
        @if (q.message) {
          <p id="confirm-message">{{ q.message }}</p>
        }
        <div class="actions">
          @if (q.cancelLabel !== null) {
            <button type="button" class="btn no" (click)="answer(false)">{{ q.cancelLabel ?? 'Cancel' }}</button>
          }
          <button type="button" class="btn yes" [class.primary]="q.tone !== 'danger'" (click)="answer(true)">
            {{ q.confirmLabel ?? 'OK' }}
          </button>
        </div>
      </dialog>
    }
  `,
  styles: `
    .confirm {
      width: min(24rem, calc(100vw - 2rem));
      padding: 1.5rem 1.4rem 1.25rem;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background:
        radial-gradient(20rem 9rem at 50% -20%, rgb(var(--accent-rgb) / 0.14), transparent 70%),
        var(--surface);
      color: var(--text);
      box-shadow: var(--shadow-dialog);
      text-align: center;
      animation: pop 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.3) both;

      &::backdrop {
        background: var(--backdrop);
        backdrop-filter: blur(3px);
        animation: fade 0.2s ease both;
      }

      &.danger {
        background:
          radial-gradient(20rem 9rem at 50% -20%, var(--danger-soft), transparent 70%),
          var(--surface);
      }
    }

    .icon {
      display: grid;
      place-items: center;
      width: 3.5rem;
      height: 3.5rem;
      margin: 0 auto 0.75rem;
      border-radius: 50%;
      background: var(--primary-soft);
      color: var(--primary);
      font-size: 1.8rem;
      animation: wiggle 0.6s 0.2s ease both;
    }

    h2 {
      margin: 0;
      font-size: 1.25rem;
      font-weight: 800;
      line-height: 1.25;
    }

    p {
      margin: 0.5rem 0 0;
      color: var(--muted);
      line-height: 1.45;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.6rem;
      margin-top: 1.4rem;

      .btn {
        flex: 1 1 8rem;
      }
    }

    .danger .icon {
      background: var(--danger-soft);
      color: var(--danger);
    }

    .danger .yes {
      border-color: var(--danger);
      background: var(--danger);
      color: #fff;

      &:hover {
        filter: brightness(1.08);
      }
    }

    @keyframes pop {
      from {
        opacity: 0;
        transform: scale(0.9) translateY(0.5rem);
      }
    }

    @keyframes fade {
      from {
        opacity: 0;
      }
    }

    @keyframes wiggle {
      30% {
        transform: rotate(-12deg) scale(1.1);
      }
      60% {
        transform: rotate(8deg);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .confirm,
      .confirm::backdrop,
      .icon {
        animation: none;
      }
    }
  `,
})
export class ConfirmDialog {
  protected readonly confirm = inject(ConfirmService);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => {
      const dialog = this.dialog()?.nativeElement;
      if (!dialog) return;
      if (!dialog.open) dialog.showModal();
      const danger = this.confirm.current()?.tone === 'danger';
      (dialog.querySelector<HTMLButtonElement>(danger ? '.no' : '.yes') ?? dialog.querySelector<HTMLButtonElement>('.yes'))?.focus();
    });
  }

  protected answer(yes: boolean): void {
    this.dialog()?.nativeElement.close();
    this.confirm.current()?.resolve(yes);
  }

  /** A click on the dimmed area around the box lands on the dialog itself. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === this.dialog()?.nativeElement) this.answer(false);
  }
}
