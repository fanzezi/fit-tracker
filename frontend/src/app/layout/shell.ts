import { Component, ElementRef, HostListener, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AchievementToast } from '../achievements/achievement-toast';
import { AchievementService } from '../achievements/achievement.service';
import { AuthService } from '../core/auth.service';
import { ThemeService } from '../core/theme.service';
import { GarminSync } from '../garmin/garmin-sync.service';
import { GarminToast } from '../garmin/garmin-toast';
import { MoodPrompt } from '../mood/mood-prompt/mood-prompt';
import { Avatar } from '../shared/avatar';
import { Icon, IconName } from '../shared/icon';
import { MoodFace } from '../mood/mood-face';
import { SECTIONS, Section, isUnder, pathOf, sectionOf, tabOf } from './sections';
import { Tour } from './tour/tour';
import { ConfirmDialog } from '../shared/confirm/confirm-dialog';
import { ConfirmService } from '../shared/confirm/confirm.service';
import { WorkoutDone } from '../workouts/workout-done/workout-done';
import { WorkoutDoneService } from '../workouts/workout-done/workout-done.service';
import { moodFor } from '../mood/mood.models';
import { MoodService } from '../mood/mood.service';

/** Layout for signed-in pages: top bar with navigation, the page itself, and the daily mood prompt. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MoodPrompt, Avatar, Icon, MoodFace, Tour, AchievementToast, GarminToast, WorkoutDone, ConfirmDialog],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  private readonly mood = inject(MoodService);
  private readonly router = inject(Router);
  private readonly achievements = inject(AchievementService);
  private readonly garmin = inject(GarminSync);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** Today's mood, as a face next to "Mood" in the nav, once logged. */
  protected readonly todayMood = computed(() => {
    const entry = this.mood.todayEntry();
    return entry ? moodFor(entry.score) : null;
  });

  /** Focus mode has its own bottom bar. */
  protected readonly inFocus = computed(() => /^\/workouts\/[^/]+\/focus/.test(this.url()));

  /** Train, Progress and Goals: one item each in the menus, their pages as tabs above them. */
  protected readonly sections = SECTIONS;
  protected readonly currentSection = computed(() => sectionOf(this.url()));
  /** The tabs, on a section's own pages (not on an editor or one exercise below them). */
  protected readonly sectionTabs = computed(() => (tabOf(this.url()) ? this.currentSection() : undefined));

  /** Each section opens on the tab you were last on (this visit), so Progress gets you back to Records. */
  private readonly lastTab = signal<Partial<Record<Section['key'], string>>>({});
  protected linkFor(section: Section): string {
    return this.lastTab()[section.key] ?? section.tabs[0].path;
  }

  /** Phones: what the tab bar has no room for, behind "More". */
  private readonly goals = SECTIONS.find((s) => s.key === 'goals')!;
  protected readonly moreLinks = computed(() => {
    const path = pathOf(this.url());
    return [
      { path: this.linkFor(this.goals), label: 'Goals', icon: 'target' as IconName, mood: undefined as number | undefined, hint: 'Weekly goals, your monthly challenge and achievements', active: this.currentSection() === this.goals },
      { path: '/mood', label: 'Mood', icon: 'smile' as IconName, mood: this.todayMood()?.score, hint: 'How you have felt, day by day', active: isUnder(path, '/mood') },
      { path: '/account', label: 'Profile', icon: 'user' as IconName, mood: undefined, hint: 'Photo, body, stats and settings', active: isUnder(path, '/account') },
    ];
  });
  protected readonly inMore = computed(() => this.moreLinks().some((l) => l.active));

  /** The menu under your picture: profile, appearance, light or dark, and log out. */
  protected readonly onAccount = computed(() => isUnder(pathOf(this.url()), '/account'));
  protected readonly menuOpen = signal(false);
  private readonly userMenu = viewChild<ElementRef<HTMLElement>>('userMenu');

  /** Closes the menu; after Esc, focus goes back to the picture. */
  protected closeMenu(refocus = false): void {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    if (refocus) this.userMenu()?.nativeElement.querySelector('button')?.focus();
  }

  /** A click anywhere outside the menu closes it. */
  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (this.menuOpen() && !this.userMenu()?.nativeElement.contains(event.target as Node)) this.closeMenu();
  }

  protected readonly moreOpen = signal(false);
  private readonly moreSheet = viewChild.required<ElementRef<HTMLDialogElement>>('moreSheet');

  protected openMore(): void {
    this.moreSheet().nativeElement.showModal();
    this.moreOpen.set(true);
  }

  protected closeMore(): void {
    this.moreSheet().nativeElement.close();
  }

  /** A click on the dimmed area around the sheet lands on the dialog itself. */
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.moreSheet().nativeElement) this.closeMore();
  }

  /** The feature tour: once, the first time the app is used (after the welcome setup). */
  private readonly tourClosed = signal(false);
  protected readonly showTour = computed(() => this.auth.user()?.tourDone === false && !this.tourClosed());

  protected async tourFinished({ logWorkout }: { logWorkout: boolean }): Promise<void> {
    this.tourClosed.set(true); // hide at once; saving can happen in the background
    if (logWorkout) await this.router.navigateByUrl('/workouts/new');
    // If saving fails, the tour comes back next time: better than never being able to see it.
    await this.auth.finishTour().catch(() => undefined);
  }

  /** Ask once a day: not yet logged, not dismissed today, not on the mood page, and not during the tour. */
  /** "Good job!" right after logging or finishing a workout; the mood question and achievements wait for it. */
  protected readonly workoutDone = inject(WorkoutDoneService).current;
  /** "Are you sure?" questions asked through ConfirmService. */
  protected readonly confirmQuestion = inject(ConfirmService).current;

  protected readonly showMoodPrompt = computed(
    () => !this.showTour() && !this.workoutDone() && this.mood.todayEntry() === null && !this.mood.promptDismissed() && !this.url().startsWith('/mood'),
  );

  /** What importing new Garmin runs did. Waits like the achievements do, and the Garmin page shows it itself. */
  protected readonly garminNews = this.garmin.news;
  protected readonly showGarmin = computed(
    () => !!this.garminNews() && !this.showTour() && !this.workoutDone() && !this.showMoodPrompt() && !this.inFocus() && !this.url().startsWith('/garmin'),
  );

  @HostListener('document:visibilitychange')
  protected onVisible(): void {
    if (document.visibilityState === 'visible') this.garmin.resume();
  }

  /**
   * "Achievement unlocked", for what was reached since the last look. Not over the tour or the mood
   * question, and not on the achievements page, which shows the new ones itself.
   */
  protected readonly newAchievements = this.achievements.unlocked;
  protected readonly showAchievements = computed(
    () =>
      this.newAchievements().length > 0 &&
      !this.showTour() &&
      !this.workoutDone() &&
      !this.showMoodPrompt() &&
      !this.showGarmin() &&
      !this.url().startsWith('/achievements'),
  );

  protected achievementsSeen(): void {
    void this.achievements.markSeen(this.newAchievements().map((a) => a.key));
  }

  constructor() {
    // If this fails the prompt just stays hidden (todayEntry remains undefined).
    this.mood.loadToday().catch(() => undefined);
    void this.garmin.run();
    effect(() => {
      if (this.url().startsWith('/garmin') && this.garminNews()) this.garminNews.set(null);
    });

    // Look for new achievements after each page change (saving a workout, goal or measurement ends in
    // one) and when today's mood is logged.
    // Remember the section tab you are on.
    effect(() => {
      const url = this.url();
      const tab = tabOf(url);
      const section = sectionOf(url);
      if (tab && section) untracked(() => this.lastTab.update((last) => ({ ...last, [section.key]: tab.path })));
    });

    effect(() => {
      const url = this.url();
      this.mood.todayEntry();
      if (!url.startsWith('/achievements')) untracked(() => void this.achievements.check());
    });
  }

  protected async logout(): Promise<void> {
    this.closeMenu();
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }
}
