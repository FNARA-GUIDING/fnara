import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import type { ResultsDays } from '@fnara/contracts';
import { DEFAULT_DAYS, PERIODS } from '../days';

/** Chooses the period of everything on the page. */
@Component({
  selector: 'app-days-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './days-picker.html',
  host: { class: 'flex' },
})
export class DaysPicker {
  readonly days = input.required<ResultsDays>();

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly periods = PERIODS;

  protected choose(days: ResultsDays): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { days: days === DEFAULT_DAYS ? null : days }, queryParamsHandling: 'merge' });
  }
}
