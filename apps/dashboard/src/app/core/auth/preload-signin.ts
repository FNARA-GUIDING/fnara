import { Injectable } from '@angular/core';
import type { PreloadingStrategy, Route } from '@angular/router';
import { EMPTY, catchError, type Observable } from 'rxjs';

/** Fetches the sign-in page ahead, so that signing out opens it at once, and without a network too. */
@Injectable({ providedIn: 'root' })
export class PreloadSignin implements PreloadingStrategy {
  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    // The router asks again after every navigation, so a failure is not the end.
    return route.path === 'signin' ? load().pipe(catchError(() => EMPTY)) : EMPTY;
  }
}
