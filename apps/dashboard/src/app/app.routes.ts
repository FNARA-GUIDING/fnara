import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'health' },
  { path: 'health', loadComponent: () => import('./health/health').then((m) => m.Health) },
];
