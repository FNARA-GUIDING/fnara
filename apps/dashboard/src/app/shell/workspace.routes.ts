import type { Route, Routes } from '@angular/router';

/** A page that a later ticket builds. Replace its `soon(...)` line with a route that loads the component. */
const soon = (path: string, heading: string, text: string): Route => ({
  path,
  title: `${heading} · Fnara`,
  data: { heading, text },
  loadComponent: () => import('./coming-soon/coming-soon').then((m) => m.ComingSoon),
});

/** The pages under `/w/:workspaceId`. The names are in `pages.ts`. */
export const workspaceRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  soon('overview', 'Overview', 'You will see here what needs a look and how your guides are doing.'),
  soon('guides', 'Guides', 'You will make tours, checklists, announcements, hotspots and surveys here.'),
  soon('guides/:guideId', 'Guide', 'You will edit this guide here.'),
  soon('knowledge', 'Knowledge base', 'You will write help articles here.'),
  soon('knowledge/:articleId', 'Article', 'You will edit this article here.'),
  soon('updates', 'Product updates', 'You will tell people here what is new.'),
  soon('users', 'Users', 'You will see here who uses your app and which guides they saw.'),
  soon('users/:userId', 'User', 'You will see here what this person did.'),
  soon('install', 'Install', 'You will find the snippet for your app here.'),
  {
    path: 'settings',
    title: 'Settings · Fnara',
    loadComponent: () => import('../settings/settings/settings').then((m) => m.Settings),
    loadChildren: () => import('../settings/settings.routes').then((m) => m.settingsRoutes),
  },
  soon('publish', 'Publish', 'You will review here what changed, and publish it.'),
  soon('docs', 'Docs', 'You will find out here how everything works.'),
  { path: '**', redirectTo: 'overview' },
];
