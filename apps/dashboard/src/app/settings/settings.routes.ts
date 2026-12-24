import type { Routes } from '@angular/router';
import type { KeySettings } from './keys/keys';

/** The pages under `settings`. The names are in `settings/settings.ts`. */
export const settingsRoutes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./general/general').then((m) => m.GeneralSettings) },
  { path: 'websites', title: 'Allowed websites · Fnara', loadComponent: () => import('./websites/websites').then((m) => m.WebsiteSettings) },
  { path: 'appearance', title: 'Appearance · Fnara', loadComponent: () => import('./appearance/appearance').then((m) => m.AppearanceSettings) },
  { path: 'languages', title: 'Languages · Fnara', loadComponent: () => import('./languages/languages').then((m) => m.LanguageSettings) },
  { path: 'limits', title: 'Frequency limits · Fnara', loadComponent: () => import('./limits/limits').then((m) => m.LimitSettings) },
  { path: 'team', title: 'Team · Fnara', loadComponent: () => import('./team/team').then((m) => m.TeamSettings) },
  {
    path: 'keys',
    title: 'Keys · Fnara',
    // Without a page after signing out, when the shell takes it away.
    canDeactivate: [(page: KeySettings | null) => page?.canLeave() ?? true],
    loadComponent: () => import('./keys/keys').then((m) => m.KeySettings),
  },
  { path: '**', redirectTo: '' },
];
