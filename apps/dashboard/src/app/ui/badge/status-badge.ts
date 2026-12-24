import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { GuideStage } from '@fnara/contracts';
import { Badge } from './badge';

@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge],
  templateUrl: './status-badge.html',
  host: { class: 'flex flex-wrap items-center gap-1' },
})
export class StatusBadge {
  /** `scheduled`: published, with a start date that is still to come. */
  readonly status = input.required<GuideStage | 'scheduled'>();
  readonly changed = input(false);
}
