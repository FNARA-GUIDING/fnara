import { Injectable } from '@angular/core';
import type { Params } from '@angular/router';

/** The filters of the list of each workspace, so the way back from a guide leads to the same list. */
@Injectable({ providedIn: 'root' })
export class ListFilters {
  readonly of = new Map<string, Params>();
}
