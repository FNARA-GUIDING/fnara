import type { Routes } from '@angular/router';

/** The tabs of `/w/:workspaceId/guides/:guideId`. */
export const guidePageRoutes: Routes = [
  {
    path: '',
    title: 'Guide · Fnara',
    loadComponent: () => import('../guide-content/guide-content').then((m) => m.GuideContent),
  },
  { path: 'audience', title: 'Audience and timing · Fnara', loadComponent: () => import('../audience/audience').then((m) => m.AudienceTab) },
  { path: 'languages', title: 'Languages · Fnara', loadComponent: () => import('../translations/languages-tab').then((m) => m.LanguagesTab) },
  { path: 'results', title: 'Results · Fnara', loadComponent: () => import('../../results/guide-results/guide-results').then((m) => m.GuideResultsTab) },
  { path: 'history', title: 'History · Fnara', loadComponent: () => import('../guide-history/guide-history').then((m) => m.GuideHistory) },
  { path: '**', redirectTo: '' },
];
