import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon } from '../icon/icon';
import type { IconName } from '../icon/icons';
import { TINTS, type Tone } from '../tone';

const DEFAULT_ICONS: Record<Tone, IconName> = {
  neutral: 'info',
  primary: 'info',
  success: 'circleCheck',
  warning: 'alert',
  danger: 'alert',
  waiting: 'flag',
};

/** A note in the page. A `danger` one is read out as soon as it appears. */
@Component({
  selector: 'app-callout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './callout.html',
  host: {
    '[class]': '"flex items-start gap-3 rounded-md px-4 py-3 [&_a]:font-medium [&_a]:text-inherit " + tints[tone()]',
    '[attr.role]': 'tone() === "danger" ? "alert" : null',
  },
})
export class Callout {
  readonly tone = input<Tone>('primary');

  protected readonly tints = TINTS;
  protected readonly icon = computed(() => DEFAULT_ICONS[this.tone()]);
}
