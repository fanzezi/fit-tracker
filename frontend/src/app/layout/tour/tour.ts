import { Icon } from '../../shared/icon';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, output, signal, viewChild } from '@angular/core';
import { TOUR_STEPS } from './tour.steps';

/** Same width as $phone in shell.scss: below it the menu moves to the bottom bar. */
const PHONE_QUERY = '(max-width: 60rem)';

/**
 * A short tour of the app's features, shown once (the shell decides when).
 * Every step has "Skip tour"; Esc skips too. `finished` says whether to go and log a workout.
 */
@Component({
  selector: 'app-tour',
  imports: [Icon],
  templateUrl: './tour.html',
  styleUrl: './tour.scss',
})
export class Tour {
  readonly finished = output<{ logWorkout: boolean }>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly steps = TOUR_STEPS;
  protected readonly index = signal(0);
  protected readonly step = computed(() => TOUR_STEPS[this.index()]);
  protected readonly first = computed(() => this.index() === 0);
  protected readonly last = computed(() => this.index() === TOUR_STEPS.length - 1);
  protected readonly phone = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const media = typeof matchMedia === 'function' ? matchMedia(PHONE_QUERY) : null;
      if (media) {
        this.phone.set(media.matches);
        const update = (e: MediaQueryListEvent) => this.phone.set(e.matches);
        media.addEventListener('change', update);
        destroyRef.onDestroy(() => media.removeEventListener('change', update));
      }
      this.dialog().nativeElement.showModal();
    });
  }

  protected next(): void {
    if (this.last()) this.end(false);
    else this.index.update((i) => i + 1);
  }

  protected back(): void {
    this.index.update((i) => Math.max(0, i - 1));
  }

  protected end(logWorkout: boolean): void {
    this.dialog().nativeElement.close();
    this.finished.emit({ logWorkout });
  }

  /** Esc: the browser would close the dialog; count it as skipping instead. */
  protected cancel(event: Event): void {
    event.preventDefault();
    this.end(false);
  }
}
