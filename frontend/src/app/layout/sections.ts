/**
 * The main navigation: Home and Mood are pages of their own, the rest are sections of related pages. A section is one
 * item in the top bar (and the phone tab bar) and shows its pages as tabs above them.
 */
export interface SectionTab {
  path: string;
  label: string;
}

export interface Section {
  key: 'train' | 'progress' | 'goals';
  label: string;
  tabs: SectionTab[];
}

export const SECTIONS: Section[] = [
  {
    key: 'train',
    label: 'Train',
    tabs: [
      { path: '/routines', label: 'Routines' },
      { path: '/programs', label: 'Programs' },
    ],
  },
  {
    key: 'progress',
    label: 'Progress',
    tabs: [
      { path: '/stats', label: 'Overview' },
      { path: '/exercises', label: 'Exercises' },
      { path: '/records', label: 'Records' },
    ],
  },
  {
    key: 'goals',
    label: 'Goals',
    tabs: [
      { path: '/goals', label: 'Weekly goals' },
      { path: '/challenge', label: 'Challenge' },
      { path: '/achievements', label: 'Achievements' },
    ],
  },
];

/** The path of a URL, without the query or fragment: "/stats?date=…" → "/stats". */
export function pathOf(url: string): string {
  return url.split(/[?#]/)[0] || '/';
}

/** True when the path is the page or one below it ("/routines/new" is in "/routines"). */
export function isUnder(path: string, page: string): boolean {
  return path === page || path.startsWith(page + '/');
}

/** The section a URL is in, if any. */
export function sectionOf(url: string): Section | undefined {
  const path = pathOf(url);
  return SECTIONS.find((s) => s.tabs.some((t) => isUnder(path, t.path)));
}

/** The section tab a URL is exactly on. Pages below a tab (an editor, one exercise) show no tabs. */
export function tabOf(url: string): SectionTab | undefined {
  const path = pathOf(url);
  return SECTIONS.flatMap((s) => s.tabs).find((t) => t.path === path);
}
