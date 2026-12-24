import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guard';

/** Set by the Angular build. It is false in production, which leaves the code behind it out of the files. */
declare const ngDevMode: boolean;

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dash' },
  { path: 'health', loadComponent: () => import('./components/health/health').then((m) => m.Health) },
  {
    path: 'signin',
    title: 'Sign in · Fnara',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/signin/signin').then((m) => m.Signin),
  },
  {
    path: 'signup',
    title: 'Create your account · Fnara',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/signup/signup').then((m) => m.Signup),
  },
  {
    path: 'dash',
    title: 'Overview · Fnara',
    canActivate: [authGuard],
    loadComponent: () => import('./components/dash/dash').then((m) => m.Dash),
  },
  // Every shared component on one page, for developers and the browser tests.
  ...(ngDevMode ? [{ path: 'samples', loadComponent: () => import('./samples/samples').then((m) => m.Samples) }] : []),
  { path: '**', redirectTo: 'dash' },
];
