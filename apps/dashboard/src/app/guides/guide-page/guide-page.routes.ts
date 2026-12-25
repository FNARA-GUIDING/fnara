import type { Route, Routes } from '@angular/router';

/** A tab that a later ticket builds. It can inject `GuideEditor`. */
const soon = (path: string, title: string, text: string): Route => ({
  path,
  title: `${title} · Fnara`,
  data: { text },
  loadComponent: () => import('../guide-soon/guide-soon').then((m) => m.GuideSoon),
});

/** The tabs of `/w/:workspaceId/guides/:guideId`. */
export const guidePageRoutes: Routes = [
  {
    path: '',
    title: 'Guide · Fnara',
    data: { text: 'You will edit this guide here.' },
    loadComponent: () => import('../guide-content/guide-content').then((m) => m.GuideContent),
  },
  { path: 'audience', title: 'Audience and timing · Fnara', loadComponent: () => import('../audience/audience').then((m) => m.AudienceTab) },
  soon('languages', 'Languages', 'You will translate this guide here.'),
  { path: 'results', title: 'Results · Fnara', loadComponent: () => import('../../results/guide-results/guide-results').then((m) => m.GuideResultsTab) },
  { path: 'history', title: 'History · Fnara', loadComponent: () => import('../guide-history/guide-history').then((m) => m.GuideHistory) },
  { path: '**', redirectTo: '' },
];
