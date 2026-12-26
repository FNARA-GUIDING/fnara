import type { Route, Routes } from '@angular/router';
import type { GuidePage } from '../guides/guide-page/guide-page';
import type { UpdatePage } from '../updates/update-page/update-page';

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
  { path: 'overview', title: 'Overview · Fnara', loadComponent: () => import('../overview/overview').then((m) => m.OverviewPage) },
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
  { path: 'updates', title: 'Product updates · Fnara', loadComponent: () => import('../updates/update-list/update-list').then((m) => m.UpdateList) },
  {
    path: 'updates/:updateId',
    title: 'Product update · Fnara',
    data: { flush: true },
    canDeactivate: [(page: UpdatePage | null) => page?.canLeave() ?? true],
    loadComponent: () => import('../updates/update-page/update-page').then((m) => m.UpdatePage),
    children: [
      { path: '', pathMatch: 'full', children: [] },
      { path: 'languages', title: 'Languages · Fnara', loadComponent: () => import('../guides/translations/languages-tab').then((m) => m.LanguagesTab) },
      { path: '**', redirectTo: '' },
    ],
  },
  { path: 'users', loadChildren: () => import('../people/people.routes').then((m) => m.peopleRoutes) },
  soon('install', 'Install', 'You will find the snippet for your app here.'),
  {
    path: 'settings',
    title: 'Settings · Fnara',
    loadComponent: () => import('../settings/settings/settings').then((m) => m.Settings),
    loadChildren: () => import('../settings/settings.routes').then((m) => m.settingsRoutes),
  },
  { path: 'publish', title: 'Publish · Fnara', loadComponent: () => import('../publish/publish-page').then((m) => m.PublishPage) },
  soon('docs', 'Docs', 'You will find out here how everything works.'),
  { path: '**', redirectTo: 'overview' },
];
