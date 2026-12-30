import { Routes } from '@angular/router';
import { authGuard, guestGuard, setupGuard } from './core/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login').then((m) => m.LoginPage),
  },
  {
    // First sign-in: photo, units and body details, all optional. Full screen, like the login page.
    path: 'welcome',
    canActivate: [setupGuard],
    loadComponent: () => import('./pages/welcome/welcome').then((m) => m.WelcomePage),
  },
  {
    // Everything below needs a signed-in user and shares the top bar.
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () => import('./dashboard/dashboard').then((m) => m.DashboardPage),
      },
      {
        path: 'stats',
        loadComponent: () => import('./stats/stats-page').then((m) => m.StatsPage),
      },
      {
        path: 'workouts/start',
        loadComponent: () => import('./workouts/workout-start/workout-start').then((m) => m.WorkoutStartPage),
      },
      {
        path: 'workouts/new',
        loadComponent: () => import('./workouts/workout-editor/workout-editor').then((m) => m.WorkoutEditorPage),
      },
      {
        path: 'workouts/:id/focus',
        loadComponent: () => import('./workouts/focus/focus').then((m) => m.FocusPage),
      },
      {
        path: 'workouts/:id',
        loadComponent: () => import('./workouts/workout-editor/workout-editor').then((m) => m.WorkoutEditorPage),
      },
      {
        path: 'routines',
        loadComponent: () => import('./routines/routine-list/routine-list').then((m) => m.RoutineListPage),
      },
      {
        path: 'routines/new',
        loadComponent: () => import('./routines/routine-editor/routine-editor').then((m) => m.RoutineEditorPage),
      },
      {
        path: 'routines/:id',
        loadComponent: () => import('./routines/routine-editor/routine-editor').then((m) => m.RoutineEditorPage),
      },
      {
        path: 'programs',
        loadComponent: () => import('./programs/program-list/program-list').then((m) => m.ProgramListPage),
      },
      {
        path: 'programs/:id',
        loadComponent: () => import('./programs/program-detail/program-detail').then((m) => m.ProgramDetailPage),
      },
      {
        path: 'exercises',
        loadComponent: () => import('./exercises/exercise-list/exercise-list').then((m) => m.ExerciseListPage),
      },
      {
        path: 'exercises/:name',
        loadComponent: () => import('./exercises/exercise-history/exercise-history').then((m) => m.ExerciseHistoryPage),
      },
      {
        path: 'records',
        loadComponent: () => import('./records/records-page/records-page').then((m) => m.RecordsPage),
      },
      {
        path: 'achievements',
        loadComponent: () => import('./achievements/achievements-page/achievements-page').then((m) => m.AchievementsPage),
      },
      {
        path: 'goals',
        loadComponent: () => import('./goals/goals-page/goals-page').then((m) => m.GoalsPage),
      },
      {
        path: 'challenge',
        loadComponent: () => import('./challenges/challenge-page').then((m) => m.ChallengePage),
      },
      {
        path: 'mood',
        loadComponent: () => import('./mood/mood-page/mood-page').then((m) => m.MoodPage),
      },
      {
        path: 'garmin',
        loadComponent: () => import('./garmin/garmin-page').then((m) => m.GarminImportPage),
      },
      {
        path: 'account',
        loadComponent: () => import('./pages/account/account').then((m) => m.AccountPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
