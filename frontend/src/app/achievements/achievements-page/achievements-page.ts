import { Icon } from '../../shared/icon';
import { Component, computed, inject, resource, signal } from '@angular/core';
import { formatShortDate } from '../../shared/format';
import {
  ACHIEVEMENT_GROUPS,
  Achievement,
  AchievementGroup,
  achievementDescription,
  achievementGroup,
  achievementIcon,
  achievementPercent,
  achievementProgress,
  achievementTitle,
  isChallenge,
} from '../achievement.models';
import { AchievementService } from '../achievement.service';

type Filter = 'all' | 'unlocked' | 'locked';

/** Every achievement, by group: reached ones with their day, locked ones with how far along you are. */
@Component({
  selector: 'app-achievements-page',
  imports: [Icon],
  templateUrl: './achievements-page.html',
  styleUrl: './achievements-page.scss',
})
export class AchievementsPage {
  private readonly service = inject(AchievementService);

  /** Looking at the page counts as seeing them: they're marked "New" here and not celebrated again. */
  protected readonly achievements = resource({
    loader: async () => {
      const all = await this.service.list();
      const fresh = all.filter((a) => a.isNew).map((a) => a.key);
      void this.service.markSeen(fresh);
      return all;
    },
  });

  protected readonly filter = signal<Filter>('all');
  protected readonly filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'unlocked', label: 'Unlocked' },
    { id: 'locked', label: 'Locked' },
  ];

  /** The fixed achievements; completed monthly challenges show with the challenge card instead. */
  private readonly fixed = computed(() => (this.achievements.value() ?? []).filter((a) => !isChallenge(a)));
  protected readonly unlockedCount = computed(() => this.fixed().filter((a) => a.achievedOn).length);
  protected readonly total = computed(() => this.fixed().length);
  protected readonly percent = computed(() => (this.total() ? Math.round((this.unlockedCount() / this.total()) * 100) : 0));

  /** Groups, each with its achievements (reached first, in catalog order) and how many are reached. */
  protected readonly groups = computed(() => {
    const all = this.fixed();
    const filter = this.filter();
    return ACHIEVEMENT_GROUPS.map((group) => {
      const mine = all.filter((a) => achievementGroup(a) === group.id);
      const shown = mine
        .filter((a) => filter === 'all' || (filter === 'unlocked') === !!a.achievedOn)
        .sort((a, b) => Number(!!b.achievedOn) - Number(!!a.achievedOn));
      return { ...group, items: shown, unlocked: mine.filter((a) => a.achievedOn).length, total: mine.length };
    }).filter((g) => g.items.length > 0);
  });

  protected readonly title = achievementTitle;
  protected readonly description = achievementDescription;
  protected readonly icon = achievementIcon;
  protected readonly progress = achievementProgress;
  protected readonly percentOf = achievementPercent;
  protected readonly date = (iso: string) => formatShortDate(iso);
  protected readonly trackGroup = (g: { id: AchievementGroup }) => g.id;
  protected readonly trackItem = (a: Achievement) => a.key;
}
