import { DatePipe } from '@angular/common';
import { Component, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { AuthService, User } from '../core/auth.service';
import { Avatar } from '../shared/avatar';
import { problemMessage } from './measurements/measurement.models';
import { squarePhoto } from './photo';

/** The top of the profile page: photo (change or remove), name (edit) and log out. */
@Component({
  selector: 'app-profile-card',
  imports: [Avatar, DatePipe],
  template: `
    @let u = user();
    <section class="card profile-card">
      <div class="photo">
        <span class="ring"><app-avatar [name]="u.displayName" [photoUrl]="u.photoUrl" /></span>
        <button type="button" class="camera" (click)="file.click()" [disabled]="busy()"
                [attr.aria-label]="u.photoUrl ? 'Change photo' : 'Add a photo'" [title]="u.photoUrl ? 'Change photo' : 'Add a photo'">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
        </button>
        <input #file type="file" accept="image/*" hidden (change)="pick($event)" />
      </div>

      <div class="who">
        @if (editing()) {
          <form class="name-form" (submit)="$event.preventDefault(); saveName()">
            <div class="field">
              <label for="display-name" class="visually-hidden">Your name</label>
              <input id="display-name" #nameInput [value]="u.displayName" maxlength="100" autocomplete="name" />
            </div>
            <button type="submit" class="btn primary" [disabled]="busy()">Save</button>
            <button type="button" class="btn" (click)="editing.set(false)">Cancel</button>
          </form>
        } @else {
          <h2>
            {{ u.displayName }}
            <button type="button" class="btn icon edit" (click)="startEditing()" aria-label="Edit your name" title="Edit your name">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" /></svg>
            </button>
          </h2>
        }
        <span class="muted">
          @if (u.memberSince) {
            Member since {{ u.memberSince | date: 'MMMM y' }}
          }
        </span>
        <div class="photo-actions">
          <button type="button" class="link" (click)="file.click()" [disabled]="busy()">
            {{ busy() ? 'Saving…' : u.photoUrl ? 'Change photo' : 'Add a photo' }}
          </button>
          @if (u.photoUrl) {
            <button type="button" class="link" (click)="removePhoto()" [disabled]="busy()">Remove photo</button>
          }
        </div>
        @if (message(); as text) {
          <p class="alert" role="alert">{{ text }}</p>
        }
      </div>

      <button type="button" class="btn logout" (click)="logout.emit()">Log out</button>
    </section>
  `,
  styles: `
    .profile-card { display: flex; align-items: center; gap: 1.25rem; padding: 1.25rem; }
    .photo { position: relative; flex: none; }
    .ring {
      display: block; width: 5.5rem; height: 5.5rem; border-radius: 50%;
      background: var(--surface-2); font-size: 2.25rem; font-weight: 700;
      box-shadow: 0 0 0 3px var(--surface), 0 0 0 5px var(--primary);
    }
    .camera {
      position: absolute; right: -0.25rem; bottom: -0.25rem; display: grid; place-items: center;
      width: 2.1rem; height: 2.1rem; border-radius: 50%; border: 2px solid var(--surface);
      background: var(--accent-gradient); color: var(--on-accent); cursor: pointer; box-shadow: var(--shadow-small);
      svg { width: 1.05rem; height: 1.05rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
      &:disabled { opacity: 0.6; cursor: default; }
    }
    .who { display: grid; gap: 0.2rem; flex: 1; min-width: 0; }
    h2 {
      display: flex; align-items: center; gap: 0.35rem; margin: 0; font-size: 1.35rem; min-width: 0;
      overflow-wrap: anywhere;
    }
    .edit { width: 2rem; height: 2rem; flex: none;
      svg { width: 0.95rem; height: 0.95rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; } }
    .name-form { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap;
      .field { flex: 1 1 12rem; margin: 0; } }
    .muted { color: var(--muted); font-size: 0.875rem; }
    .photo-actions { display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 0.15rem; }
    .link {
      background: none; border: 0; padding: 0; color: var(--primary); font: inherit; font-size: 0.875rem;
      font-weight: 600; cursor: pointer;
      &:hover { text-decoration: underline; }
      &:disabled { color: var(--muted); cursor: default; text-decoration: none; }
    }
    .alert { margin: 0.4rem 0 0; }
    .logout { flex: none; align-self: flex-start; }
    @media (max-width: 30rem) {
      .profile-card { flex-wrap: wrap; }
      .ring { width: 4.5rem; height: 4.5rem; font-size: 1.85rem; }
      .logout { order: 3; width: 100%; }
    }
  `,
})
export class ProfileCard {
  readonly user = input.required<User>();
  readonly logout = output<void>();

  private readonly auth = inject(AuthService);
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  protected readonly editing = signal(false);
  protected readonly busy = signal(false);
  protected readonly message = signal<string | null>(null);

  protected startEditing(): void {
    this.message.set(null);
    this.editing.set(true);
    setTimeout(() => this.nameInput()?.nativeElement.select());
  }

  protected async saveName(): Promise<void> {
    const name = this.nameInput()?.nativeElement.value.trim() ?? '';
    if (!name) return this.message.set('Enter a name.');
    if (name === this.user().displayName) return this.editing.set(false);
    await this.run(async () => {
      await this.auth.updateProfile({ displayName: name });
      this.editing.set(false);
    }, "Couldn't save your name.");
  }

  protected async pick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // choosing the same file again should work too
    if (!file) return;
    if (!file.type.startsWith('image/')) return this.message.set('Choose a picture (JPEG, PNG, WebP…).');

    await this.run(async () => {
      let photo: Blob;
      try {
        photo = await squarePhoto(file);
      } catch {
        throw new Error("This browser can't read that picture. Try a JPEG or PNG.");
      }
      await this.auth.uploadPhoto(photo);
    }, "Couldn't save the photo.");
  }

  protected async removePhoto(): Promise<void> {
    await this.run(() => this.auth.removePhoto(), "Couldn't remove the photo.");
  }

  private async run(action: () => Promise<unknown>, fallback: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      await action();
    } catch (err) {
      this.message.set(err instanceof Error && !('status' in err) ? err.message : problemMessage(err, fallback));
    } finally {
      this.busy.set(false);
    }
  }
}
