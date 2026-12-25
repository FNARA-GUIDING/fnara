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
    // Also for people who are signed in: changing the password asks for the current one.
    path: 'forgot-password',
    title: 'Forgot your password · Fnara',
    loadComponent: () => import('./auth/forgot-password/forgot-password').then((m) => m.ForgotPassword),
  },
  {
    // The link in the email signs in on the way here.
    path: 'reset-password',
    title: 'Choose a new password · Fnara',
    loadComponent: () => import('./auth/reset-password/reset-password').then((m) => m.ResetPassword),
  },
  {
    // Without a guard, which would copy the secret after "#" into the address of the sign-in page.
    path: 'invitation',
    title: 'Invitation · Fnara',
    loadComponent: () => import('./workspaces/invitation/invitation').then((m) => m.InvitationPage),
  },
  {
    path: 'account',
    title: 'Your account · Fnara',
    canActivate: [authGuard],
    loadComponent: () => import('./account/account').then((m) => m.AccountPage),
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
  {
    // Anyone can read it, without signing in. The feed of the API links to these addresses.
    path: 'updates/:slug',
    loadComponent: () => import('./public-updates/public-page/public-page').then((m) => m.PublicPage),
    children: [
      { path: '', loadComponent: () => import('./public-updates/update-feed/update-feed').then((m) => m.UpdateFeed) },
      { path: ':updateId', loadComponent: () => import('./public-updates/update-view/update-view').then((m) => m.UpdateView) },
    ],
  },
  // Every shared component on one page, for developers and the browser tests.
  ...(ngDevMode ? [{ path: 'samples', loadComponent: () => import('./samples/samples').then((m) => m.Samples) }] : []),
  { path: '**', redirectTo: '' },
];
