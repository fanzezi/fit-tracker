import { IconName } from '../../shared/icon';

/** One page of the feature tour. "where" says how to get there, which differs between phone and computer. */
export interface TourStep {
  icon: IconName;
  title: string;
  text: string;
  where?: { wide: string; phone: string };
}

export const TOUR_STEPS: TourStep[] = [
  {
    icon: 'hand',
    title: 'Welcome to FitTrack',
    text: "Here's a quick look at what you can do. It takes about a minute, and you can skip it at any step.",
  },
  {
    icon: 'plus',
    title: 'Log a workout',
    text: "Start your program's next day or a routine, or write down a workout you already did: sets, reps and weight at the gym, distance and time for a run, or a yoga session.",
    where: { wide: '“+ Workout”, top right', phone: 'the + button at the bottom' },
  },
  {
    icon: 'target',
    title: 'Focus mode',
    text: 'Working out right now? Start a routine to see one exercise at a time and log each set as you finish it. You can pick up where you left off on any device.',
    where: { wide: 'Start on any routine', phone: 'Start on any routine' },
  },
  {
    icon: 'pencil',
    title: 'Routines',
    text: 'Save the workouts you repeat, with their exercises and targets: gym, yoga, running or anything else.',
    where: { wide: 'Train in the top menu', phone: 'Train at the bottom' },
  },
  {
    icon: 'clipboard',
    title: 'Programs',
    text: 'Follow a ready-made plan day by day. FitTrack remembers which day comes next.',
    where: { wide: 'Train → Programs', phone: 'Train → Programs' },
  },
  {
    icon: 'chart',
    title: 'Home and progress',
    text: "Home shows what's next: your program's next day, this week and this month's challenge. Progress has the calendar of what you did, your totals and how each exercise is progressing.",
    where: { wide: 'Home and Progress in the top menu', phone: 'Home and Progress at the bottom' },
  },
  {
    icon: 'flag',
    title: 'Goals and challenges',
    text: 'Set a weekly habit, like training 4 days a week, and see how many weeks in a row you make it. Each month, pick a challenge to aim for, and collect achievements along the way.',
    where: { wide: 'Goals in the top menu', phone: 'More → Goals' },
  },
  {
    icon: 'trophy',
    title: 'Records and history',
    text: 'Beat your best and FitTrack celebrates it. Every exercise has its own history, with a chart of how it has changed.',
    where: { wide: 'Progress → Records or Exercises', phone: 'Progress → Records or Exercises' },
  },
  {
    icon: 'smile',
    title: 'Mood',
    text: 'Once a day FitTrack asks how you feel, so you can see how mood and training go together.',
    where: { wide: 'Mood in the top menu', phone: 'More → Mood' },
  },
  {
    icon: 'user',
    title: 'Your profile',
    text: 'Your photo, body measurements and all-time stats, kg or lb, how FitTrack looks, and a download of all your data. Log out is there too.',
    where: { wide: 'your picture, top right', phone: 'your picture, top right' },
  },
  {
    icon: 'rocket',
    title: "You're all set",
    text: 'A good first step: log a workout, or save a routine you do often.',
  },
];
