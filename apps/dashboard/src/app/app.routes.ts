import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dash' },
  { path: 'health', loadComponent: () => import('./components/health/health').then((m) => m.Health) },
  {
    path: 'signin',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/signin/signin').then((m) => m.Signin),
  },
  {
    path: 'signup',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/signup/signup').then((m) => m.Signup),
  },
  {
    path: 'dash',
    canActivate: [authGuard],
    loadComponent: () => import('./components/dash/dash').then((m) => m.Dash),
  },
  { path: '**', redirectTo: 'dash' },
];
