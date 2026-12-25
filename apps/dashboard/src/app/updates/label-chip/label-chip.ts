import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { UpdateLabel } from '@fnara/contracts';
import { textOn } from '../../../theme/guide-colors';

/** A label as people see it. */
@Component({
  selector: 'app-label-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './label-chip.html',
  host: { class: 'inline-flex max-w-full' },
})
export class LabelChip {
  readonly label = input.required<UpdateLabel>();
  protected readonly textColor = computed(() => textOn(this.label().color));
}
