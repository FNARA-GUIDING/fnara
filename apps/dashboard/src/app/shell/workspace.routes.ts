import type { Route, Routes } from '@angular/router';
import type { GuidePage } from '../guides/guide-page/guide-page';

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
  { path: 'guides', title: 'Guides · Fnara', loadComponent: () => import('../guides/guide-list/guide-list').then((m) => m.GuideList) },
  {
    path: 'guides/:guideId',
    data: { flush: true },
    // No page: the shell hides the outlet when there is no access to the workspace.
    canDeactivate: [(page: GuidePage | null) => page?.canLeave() ?? true],
    loadComponent: () => import('../guides/guide-page/guide-page').then((m) => m.GuidePage),
    loadChildren: () => import('../guides/guide-page/guide-page.routes').then((m) => m.guidePageRoutes),
  },
  soon('knowledge', 'Knowledge base', 'You will write help articles here.'),
  soon('knowledge/:articleId', 'Article', 'You will edit this article here.'),
  soon('updates', 'Product updates', 'You will tell people here what is new.'),
  soon('users', 'Users', 'You will see here who uses your app and which guides they saw.'),
  soon('users/:userId', 'User', 'You will see here what this person did.'),
  soon('install', 'Install', 'You will find the snippet for your app here.'),
  soon('settings', 'Settings', 'You will change the name, websites, look and team of this workspace here.'),
  soon('publish', 'Publish', 'You will review here what changed, and publish it.'),
  soon('docs', 'Docs', 'You will find out here how everything works.'),
  { path: '**', redirectTo: 'overview' },
];
