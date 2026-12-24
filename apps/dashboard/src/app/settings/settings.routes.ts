import type { Routes } from '@angular/router';

/** The pages under `settings`. The names are in `settings/settings.ts`. */
export const settingsRoutes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./general/general').then((m) => m.GeneralSettings) },
  { path: 'websites', title: 'Allowed websites · Fnara', loadComponent: () => import('./websites/websites').then((m) => m.WebsiteSettings) },
  { path: 'team', title: 'Team · Fnara', loadComponent: () => import('./team/team').then((m) => m.TeamSettings) },
  { path: 'keys', title: 'Keys · Fnara', loadComponent: () => import('./keys/keys').then((m) => m.KeySettings) },
  { path: '**', redirectTo: '' },
];
