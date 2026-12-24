import { type Signal, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { ResultsDays } from '@fnara/contracts';
import { map } from 'rxjs';

export const PERIODS: ResultsDays[] = [7, 30, 90];
export const DEFAULT_DAYS: ResultsDays = 30;

const read = (given: string | null): ResultsDays => PERIODS.find((days) => String(days) === given) ?? DEFAULT_DAYS;

/** The period in the address (`?days=7`), so a reload, the back button and a shared link keep it. `<app-days-picker>` changes it. */
export function daysInAddress(): Signal<ResultsDays> {
  const route = inject(ActivatedRoute);
  return toSignal(route.queryParamMap.pipe(map((params) => read(params.get('days')))), { initialValue: read(route.snapshot.queryParamMap.get('days')) });
}
