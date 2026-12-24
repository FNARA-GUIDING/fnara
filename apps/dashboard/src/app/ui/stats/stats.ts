import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from '../icon/icon';

export interface Stat {
  label: string;
  /** As it is shown: `5,480` or `48%`. */
  value: string;
  note?: string;
  /** Adds an arrow and a color to the note, which still has to say it in words. */
  trend?: 'up' | 'down';
}

/** Big numbers side by side. */
@Component({
  selector: 'app-stats',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './stats.html',
  host: { class: 'block' },
})
export class Stats {
  readonly items = input.required<Stat[]>();
}
