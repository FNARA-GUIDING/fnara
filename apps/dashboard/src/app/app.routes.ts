import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guard';

/** Set by the Angular build. It is false in production, which leaves the code behind it out of the files. */
declare const ngDevMode: boolean;

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Fnara',
    canActivate: [authGuard],
    loadComponent: () => import('./workspaces/start/start').then((m) => m.Start),
  },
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
    path: 'welcome',
    title: 'Create your first workspace · Fnara',
    canActivate: [authGuard],
    loadComponent: () => import('./workspaces/welcome/welcome').then((m) => m.Welcome),
  },
  {
    path: 'workspaces',
    title: 'Your workspaces · Fnara',
    canActivate: [authGuard],
    loadComponent: () => import('./workspaces/workspace-list/workspace-list').then((m) => m.WorkspaceList),
  },
  {
    path: 'w/:workspaceId',
    canActivate: [authGuard],
    loadComponent: () => import('./shell/shell/shell').then((m) => m.Shell),
    loadChildren: () => import('./shell/workspace.routes').then((m) => m.workspaceRoutes),
  },
  // Every shared component on one page, for developers and the browser tests.
  ...(ngDevMode ? [{ path: 'samples', loadComponent: () => import('./samples/samples').then((m) => m.Samples) }] : []),
  { path: '**', redirectTo: '' },
];
