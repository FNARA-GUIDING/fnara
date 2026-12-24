import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconTile } from '../icon/icon-tile';
import type { IconName } from '../icon/icons';

/** Says what will be here, with the button that starts it inside the element. */
@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconTile],
  templateUrl: './empty-state.html',
  host: { class: 'grid justify-items-center gap-2 px-5 py-12 text-center' },
})
export class EmptyState {
  readonly icon = input.required<IconName>();
  readonly heading = input.required<string>();
  readonly text = input.required<string>();
}
