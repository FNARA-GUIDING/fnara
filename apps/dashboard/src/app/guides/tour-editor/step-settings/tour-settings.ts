import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { TourContent } from '@fnara/contracts';
import { Panel } from '../../../ui/panel/panel';

/** What holds for every step of the tour. */
@Component({
  selector: 'app-tour-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Panel],
  templateUrl: './tour-settings.html',
  host: { class: 'block min-w-0' },
})
export class TourSettings {
  readonly showProgress = input.required<boolean>();
  readonly showBack = input.required<boolean>();
  readonly changed = output<Partial<Pick<TourContent, 'showProgress' | 'showBack'>>>();
}
