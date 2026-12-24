import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TINTS, type Tone } from '../tone';

@Component({
  selector: 'app-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './badge.html',
  host: {
    '[class]': '"inline-flex items-center gap-[5px] rounded-sm px-2 py-0.5 text-small font-medium whitespace-nowrap " + tints[tone()]',
  },
})
export class Badge {
  readonly tone = input<Tone>('neutral');
  readonly dot = input<'full' | 'empty' | 'waiting'>();

  protected readonly tints = TINTS;
}
