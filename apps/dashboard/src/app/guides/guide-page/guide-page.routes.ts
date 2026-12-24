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
  soon('', 'Guide', 'You will edit this guide here.'),
  { path: 'audience', title: 'Audience and timing · Fnara', loadComponent: () => import('../audience/audience').then((m) => m.AudienceTab) },
  soon('languages', 'Languages', 'You will translate this guide here.'),
  soon('results', 'Results', 'You will see here who saw and completed this guide.'),
  { path: 'history', title: 'History · Fnara', loadComponent: () => import('../guide-history/guide-history').then((m) => m.GuideHistory) },
  { path: '**', redirectTo: '' },
];
