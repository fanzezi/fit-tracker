import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ConfirmService } from '../../shared/confirm/confirm.service';
import { AuthService, Passkey } from '../../core/auth.service';
import { AccountPage } from './account';

const NO_STATS = {
  totalWorkouts: 0, activeDays: 0, firstWorkout: null, totalMinutes: 0, totalDistanceKm: 0, totalVolumeKg: 0, totalSets: 0,
  longestStreakDays: 0, currentStreakDays: 0, favouriteType: null, favouriteExercise: null, milestones: [],
};

describe('AccountPage', () => {
  const passkey = (id: string, name: string, extra: Partial<Passkey> = {}): Passkey => ({
    id,
    name,
    isBackedUp: false,
    createdAt: '2026-12-01T10:00:00Z',
    lastUsedAt: null,
    ...extra,
  });

  async function render(list: Passkey[]) {
    const auth = {
      user: signal({ id: 'u1', displayName: 'Jo' }),
      passkeysSupported: () => true,
      addPasskey: vi.fn().mockResolvedValue(undefined),
      removePasskey: vi.fn().mockResolvedValue(undefined),
      logout: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [AccountPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: auth }],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AccountPage);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne('/api/account/passkeys').flush(list);
    // The other sections load their own data.
    http.expectOne((r) => r.url.startsWith('/api/profile/stats')).flush(NO_STATS);
    http.expectOne('/api/measurements').flush([]);
    http.expectOne((r) => r.url.startsWith('/api/achievements')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, auth, el: fixture.nativeElement as HTMLElement };
  }

  it('lists the passkeys with a synced badge', async () => {
    const { el } = await render([
      passkey('p1', 'Windows · Edge'),
      passkey('p2', 'iPhone · Safari', { isBackedUp: true, lastUsedAt: '2026-12-16T08:00:00Z' }),
    ]);

    const rows = el.querySelectorAll('.list li');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('not used yet');
    expect(rows[1].querySelector('.badge')?.textContent).toContain('Synced');
    expect(rows[1].textContent).toContain('last used');
  });

  it("won't remove the only passkey", async () => {
    const { el } = await render([passkey('p1', 'Laptop')]);

    expect(el.querySelector<HTMLButtonElement>('.list .btn.danger')!.disabled).toBe(true);
  });

  it('adds a passkey and reloads the list', async () => {
    const { el, auth, http, fixture } = await render([]);
    expect(el.querySelector('.passkeys .empty')?.textContent).toContain('No passkeys yet');

    el.querySelector<HTMLButtonElement>('.passkeys .btn.primary')!.click();
    await new Promise((r) => setTimeout(r));
    TestBed.tick();

    expect(auth.addPasskey).toHaveBeenCalledOnce();
    http.expectOne('/api/account/passkeys').flush([passkey('p1', 'Laptop')]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelectorAll('.list li').length).toBe(1);
  });

  it('removes a passkey after confirming', async () => {
    const { el, auth, http } = await render([passkey('p1', 'Laptop'), passkey('p2', 'Phone')]);
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);

    el.querySelectorAll<HTMLButtonElement>('.list .btn.danger')[0].click();
    await new Promise((r) => setTimeout(r));
    TestBed.tick();

    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remove "Laptop"?', tone: 'danger' }));
    expect(auth.removePasskey).toHaveBeenCalledWith('p1');
    http.expectOne('/api/account/passkeys').flush([passkey('p2', 'Phone')]);
  });

  it('lets you pick a theme', async () => {
    localStorage.clear();
    const { el, fixture } = await render([passkey('p1', 'Laptop')]);
    const pressed = () => el.querySelector('.segments [aria-pressed="true"]')?.textContent?.trim();
    expect(pressed()).toBe('Device');

    [...el.querySelectorAll<HTMLButtonElement>('.segments button')].find((b) => b.textContent?.includes('Light'))!.click();
    fixture.detectChanges();

    expect(pressed()).toBe('Light');
    localStorage.clear();
  });

  it('lets you pick a color, text size and more, and go back to the default', async () => {
    localStorage.clear();
    const { el, fixture } = await render([passkey('p1', 'Laptop')]);
    const card = el.querySelector('app-appearance-card')!;
    const button = (group: string, label: string) =>
      [...card.querySelectorAll<HTMLButtonElement>(`[aria-labelledby="${group}"] button`)].find(
        (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
      )!;
    expect(card.textContent).not.toContain('Reset to default');

    button('look-accent', 'Ocean').click();
    button('look-text', 'Large').click();
    button('look-corners', 'Square').click();
    button('look-background', 'Plain').click();
    card.querySelector<HTMLInputElement>('#look-motion')!.click();
    fixture.detectChanges();
    TestBed.tick();

    const root = document.documentElement.dataset;
    expect({ ...root }).toMatchObject({ accent: 'ocean', textSize: 'large', corners: 'square', background: 'plain', motion: 'reduced' });
    expect(button('look-accent', 'Ocean').getAttribute('aria-pressed')).toBe('true');
    expect(card.textContent).toContain('Just the background color.');

    button('look-background', 'Ripples').click();
    fixture.detectChanges();
    TestBed.tick();
    expect(root['background']).toBe('ripples');
    expect(card.querySelectorAll('.bg-preview').length).toBe(6);
    expect(card.textContent).toContain('like a drop in water');

    [...card.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Reset to default'))!.click();
    fixture.detectChanges();
    TestBed.tick();
    expect({ ...root }).toMatchObject({ accent: 'default', textSize: 'medium', corners: 'rounded', background: 'decorated', motion: 'full' });
    expect(card.textContent).not.toContain('Reset to default');
    localStorage.clear();
  });
});
