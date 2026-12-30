import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService, User } from '../core/auth.service';
import { formatRecord } from '../records/record.models';
import { createExerciseForm, exerciseValue } from '../shared/exercise-form';
import { describeValues } from '../shared/format';
import { formatWeight, units, weightFromForm } from '../shared/units';
import { LifetimeStats, LifetimeStatsCard } from './lifetime-stats';
import { Measurement, MeasurementStore } from './measurements/measurement.models';
import { MeasurementsCard } from './measurements/measurements';
import { ProfileCard } from './profile-card';
import { ProfileDetails, ageOn, bmi, bmiRange } from './profile-details';

const imperial = () => units.set({ weight: 'Lb', distance: 'Mi' });
const tick = () => new Promise((r) => setTimeout(r));

afterEach(() => units.set({ weight: 'Kg', distance: 'Km' }));

describe('units', () => {
  it('shows kg and km by default, lb and miles when chosen', () => {
    expect(formatWeight(62.5)).toBe('62.5 kg');
    expect(describeValues({ sets: 4, reps: 8, weightKg: 60 })).toBe('4 × 8 · 60 kg');

    imperial();
    expect(formatWeight(62.5)).toBe('137.8 lb');
    expect(describeValues({ distanceKm: 10, durationMinutes: 50 })).toBe('6.21 mi · 50 min');
    expect(formatRecord('LongestDistance', 42.195)).toBe('26.22 mi');
    expect(formatRecord('FastestPace', 5)).toBe('8:03 /mi'); // 5:00 /km
  });

  it('keeps the stored kg when an unchanged number comes back from a form', () => {
    imperial();
    expect(weightFromForm(137.8, 62.5)).toBe(62.5);
    expect(weightFromForm(140, 62.5)).toBe(63.5); // changed: converted, to two decimals
  });

  it('exercise forms show and take the chosen units', () => {
    imperial();
    const form = createExerciseForm(() => 'Gym', 'Bench press', { sets: 3, reps: 8, weightKg: 62.5 });
    expect(form.controls.weightKg.value).toBe(137.8);
    expect(exerciseValue(form, 'Gym').values).toEqual({ sets: 3, reps: 8, weightKg: 62.5 });

    form.controls.weightKg.setValue(145);
    expect(exerciseValue(form, 'Gym').values.weightKg).toBe(65.77);
    form.controls.weightKg.setValue(2300); // more than 1000 kg
    expect(form.controls.weightKg.hasError('max')).toBe(true);
  });
});

describe('profile helpers', () => {
  it('works out age, BMI and its range', () => {
    expect(ageOn('1990-12-23', '2026-12-22')).toBe(35);
    expect(ageOn('1990-12-22', '2026-12-22')).toBe(36);
    expect(bmi(72, 180)).toBe(22.2);
    expect(bmiRange(22.2)).toBe('in the 18.5–24.9 range');
    expect(bmiRange(31)).toBe('30 or above');
  });

});

describe('AuthService profile', () => {
  it('saves a change together with the rest of the profile, and applies the units', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthService);

    const load = auth.loadCurrentUser();
    http.expectOne('/api/auth/me').flush({ id: 'u1', displayName: 'Jo', heightCm: 170, birthDate: null, weightUnit: 'Kg', distanceUnit: 'Km' });
    await load;

    const save = auth.updateProfile({ weightUnit: 'Lb' });
    const put = http.expectOne({ method: 'PUT', url: '/api/profile' });
    expect(put.request.body).toEqual({ displayName: 'Jo', heightCm: 170, birthDate: null, weightUnit: 'Lb', distanceUnit: 'Km' });
    put.flush({ id: 'u1', displayName: 'Jo', heightCm: 170, weightUnit: 'Lb', distanceUnit: 'Km' });
    await save;
    expect(units()).toEqual({ weight: 'Lb', distance: 'Km' });

    const photo = new Blob(['x'], { type: 'image/jpeg' });
    const upload = auth.uploadPhoto(photo);
    const req = http.expectOne({ method: 'PUT', url: '/api/profile/photo' });
    expect(req.request.headers.get('Content-Type')).toBe('image/jpeg');
    expect(req.request.body).toBe(photo);
    req.flush({ id: 'u1', displayName: 'Jo', photoUrl: '/api/profile/photo?v=1' });
    await upload;
    expect(auth.user()?.photoUrl).toBe('/api/profile/photo?v=1');
    http.verify();
  });
});

function fakeAuth(user: User) {
  const current = signal(user);
  return {
    user: current,
    updateProfile: vi.fn(async (changes: Partial<User>) => current.update((u) => ({ ...u, ...changes }))),
    uploadPhoto: vi.fn().mockResolvedValue(undefined),
    removePhoto: vi.fn().mockResolvedValue(undefined),
  };
}

describe('ProfileCard', () => {
  function render(user: User) {
    const auth = fakeAuth(user);
    TestBed.configureTestingModule({ imports: [ProfileCard], providers: [{ provide: AuthService, useValue: auth }] });
    const fixture = TestBed.createComponent(ProfileCard);
    fixture.componentRef.setInput('user', user);
    fixture.detectChanges();
    return { fixture, auth, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the photo, or the first letter without one', () => {
    expect(render({ id: 'u1', displayName: 'jo' }).el.querySelector('app-avatar')?.textContent?.trim()).toBe('J');
    TestBed.resetTestingModule();
    const { el } = render({ id: 'u1', displayName: 'Jo', photoUrl: '/api/profile/photo?v=5' });
    expect(el.querySelector('app-avatar img')?.getAttribute('src')).toBe('/api/profile/photo?v=5');
    expect(el.textContent).toContain('Remove photo');
  });

  it('edits the name', async () => {
    const { fixture, auth, el } = render({ id: 'u1', displayName: 'Jo' });
    el.querySelector<HTMLButtonElement>('.edit')!.click();
    fixture.detectChanges();

    const input = el.querySelector<HTMLInputElement>('#display-name')!;
    input.value = '  Jo Smith ';
    el.querySelector<HTMLFormElement>('.name-form')!.dispatchEvent(new Event('submit'));
    await tick();

    expect(auth.updateProfile).toHaveBeenCalledWith({ displayName: 'Jo Smith' });
  });

  it('removes the photo', async () => {
    const { auth, el } = render({ id: 'u1', displayName: 'Jo', photoUrl: '/p?v=1' });
    [...el.querySelectorAll<HTMLButtonElement>('.link')].find((b) => b.textContent?.includes('Remove'))!.click();
    await tick();
    expect(auth.removePhoto).toHaveBeenCalledOnce();
  });
});

describe('LifetimeStatsCard', () => {
  const stats: LifetimeStats = {
    totalWorkouts: 12, activeDays: 11, firstWorkout: '2026-11-02', totalMinutes: 150, totalDistanceKm: 25.5,
    totalVolumeKg: 12_400, totalSets: 140, longestStreakDays: 4, currentStreakDays: 2,
    favouriteType: 'Gym', favouriteExercise: { name: 'Bench press', timesLogged: 6 },
  };

  it('shows the totals and favourites', async () => {
    TestBed.configureTestingModule({
      imports: [LifetimeStatsCard],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(LifetimeStatsCard);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne((r) => r.url.startsWith('/api/profile/stats?today=')).flush(stats);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const tile = (label: string) => [...el.querySelectorAll('.tile')].find((t) => t.querySelector('dt')?.textContent === label);
    expect(tile('Weight lifted')?.querySelector('dd')?.textContent?.trim()).toBe('12.4K kg');
    expect(tile('Time timed')?.querySelector('dd')?.textContent?.trim()).toBe('2.5 h');
    expect(el.querySelector('.favourites a')?.getAttribute('href')).toBe('/exercises/Bench%20press');
  });
});

describe('MeasurementsCard', () => {
  const weights: Measurement[] = [
    { id: 'w3', date: '2026-12-20', kind: 'Weight', value: 72.4 },
    { id: 'w2', date: '2026-11-15', kind: 'Weight', value: 74 },
    { id: 'w1', date: '2026-11-01', kind: 'Weight', value: 75 },
    { id: 'a1', date: '2026-12-20', kind: 'Waist', value: 81 },
  ];

  async function render(list: Measurement[]) {
    TestBed.configureTestingModule({
      imports: [MeasurementsCard],
      providers: [provideHttpClient(), provideHttpClientTesting(), MeasurementStore],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(MeasurementsCard);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne('/api/measurements').flush(list);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the latest of each with its change, and a chart of the chosen one', async () => {
    const { el } = await render(weights);
    const tiles = [...el.querySelectorAll('.tile')];
    expect(tiles.map((t) => t.querySelector('strong')?.textContent)).toEqual(['72.4 kg', '81 cm']);
    expect(tiles[0].querySelector('.change')?.textContent).toBe('−1.6 kg since 15 Nov'); // about a month back, not the oldest
    expect(tiles[0].getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelectorAll('app-progress-chart circle.dot').length).toBe(3);
  });

  it('logs in lb and sends kg', async () => {
    imperial();
    const { fixture, http, el } = await render([]);
    expect(el.querySelector('.empty')?.textContent).toContain('Nothing logged yet');

    el.querySelector<HTMLButtonElement>('.head .btn.primary')!.click();
    fixture.detectChanges();
    expect(el.querySelector('label[for="m-Weight"]')?.textContent).toContain('(lb)');
    const weight = el.querySelector<HTMLInputElement>('#m-Weight')!;
    weight.value = '160';
    weight.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.log-form')!.dispatchEvent(new Event('submit'));
    await tick();

    const post = http.expectOne({ method: 'POST', url: '/api/measurements' });
    expect(post.request.body.values).toEqual({ Weight: 72.57 });
  });

  it('checks the range before sending', async () => {
    const { fixture, http, el } = await render([]);
    el.querySelector<HTMLButtonElement>('.head .btn.primary')!.click();
    fixture.detectChanges();
    const fat = el.querySelector<HTMLInputElement>('#m-BodyFat')!;
    fat.value = '90';
    fat.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('.log-form')!.dispatchEvent(new Event('submit'));
    await tick();
    fixture.detectChanges();

    http.expectNone('/api/measurements');
    expect(el.querySelector('#m-BodyFat + .error')?.textContent).toBe('2–75 %');
  });
});

describe('ProfileDetails', () => {
  async function render(user: User, weights: Measurement[] = []) {
    const auth = fakeAuth(user);
    TestBed.configureTestingModule({
      imports: [ProfileDetails],
      providers: [provideHttpClient(), provideHttpClientTesting(), MeasurementStore, { provide: AuthService, useValue: auth }],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ProfileDetails);
    fixture.componentRef.setInput('user', user);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne('/api/measurements').flush(weights);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, auth, el: fixture.nativeElement as HTMLElement };
  }

  it('shows age and BMI from the height and the latest weight', async () => {
    const { el } = await render({ id: 'u1', displayName: 'Jo', heightCm: 180, birthDate: '1990-01-01' }, [
      { id: 'w', date: '2026-12-20', kind: 'Weight', value: 72 },
    ]);
    const facts = [...el.querySelectorAll('.facts li')].map((li) => [...li.children].map((c) => c.textContent?.trim()).filter(Boolean).join(' ')).join(' · ');
    expect(facts).toContain('BMI 22.2 in the 18.5–24.9 range');
    expect(facts).toMatch(/Age \d+/);
  });

  it('saves units straight away and shows height in feet and inches for miles', async () => {
    const { fixture, auth, el } = await render({ id: 'u1', displayName: 'Jo', heightCm: 180, weightUnit: 'Kg', distanceUnit: 'Km' });
    expect(el.querySelector<HTMLInputElement>('#height-cm')!.value).toBe('180');

    [...el.querySelectorAll<HTMLButtonElement>('.unit-choice button')].find((b) => b.textContent?.includes('mi'))!.click();
    await tick();
    expect(auth.updateProfile).toHaveBeenCalledWith({ distanceUnit: 'Mi' });

    imperial(); // what the real AuthService does after saving
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('#height-ft')!.value).toBe('5');
    expect(el.querySelector<HTMLInputElement>('#height-in')!.value).toBe('10.9');
  });

  it('offers the data download', async () => {
    const { el } = await render({ id: 'u1', displayName: 'Jo' });
    const link = el.querySelector<HTMLAnchorElement>('.export a')!;
    expect(link.getAttribute('href')).toBe('/api/profile/export');
    expect(link.hasAttribute('download')).toBe(true);
  });
});
