import type { Routes } from '@angular/router';

/** The pages under `users`. */
export const peopleRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./people-area/people-area').then((m) => m.PeopleArea),
    children: [
      { path: '', pathMatch: 'full', title: 'Users · Fnara', loadComponent: () => import('./people-list/people-list').then((m) => m.PeopleList) },
      // Not the name of the person: the title ends up in the history of the browser.
      { path: ':userId', title: 'User · Fnara', loadComponent: () => import('./person-page/person-page').then((m) => m.PersonPage) },
    ],
  },
];
