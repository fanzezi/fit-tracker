import { Component, computed, input, signal } from '@angular/core';

/**
 * A person's profile photo, or the first letter of their name when there is none
 * (or the photo can't load). Fills its parent: the parent sets size, ring and shape.
 */
@Component({
  selector: 'app-avatar',
  template: `
    @if (photoUrl() && !broken()) {
      <img [src]="photoUrl()" alt="" (error)="broken.set(true)" />
    } @else {
      <span aria-hidden="true">{{ initial() }}</span>
    }
  `,
  styles: `
    :host { display: grid; place-items: center; width: 100%; height: 100%; border-radius: inherit; overflow: hidden; }
    img { width: 100%; height: 100%; object-fit: cover; border-radius: inherit; display: block; }
  `,
})
export class Avatar {
  readonly name = input.required<string>();
  readonly photoUrl = input<string | null | undefined>(null);

  protected readonly initial = computed(() => this.name().trim().charAt(0).toUpperCase() || '?');
  protected readonly broken = signal(false);
}
