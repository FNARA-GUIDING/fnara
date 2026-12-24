import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TINTS, type Tone } from '../tone';
import { Icon } from './icon';
import type { IconName } from './icons';

/** An icon on a colored square. */
@Component({
  selector: 'app-icon-tile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './icon-tile.html',
  host: {
    '[class]': '"grid flex-none place-items-center rounded-md " + (size() === "large" ? "size-12 " : "size-9 ") + tints[tone()]',
  },
})
export class IconTile {
  readonly name = input.required<IconName>();
  readonly tone = input<Tone>('primary');
  readonly size = input<'normal' | 'large'>('normal');

  protected readonly tints = TINTS;
}
