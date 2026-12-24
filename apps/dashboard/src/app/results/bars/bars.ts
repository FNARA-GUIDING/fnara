import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon } from '../../ui/icon/icon';
import { count, percentText, percentage } from '../numbers';

export interface Bar {
  id: string;
  name: string;
  people: number;
  /** Something to repair. */
  warning?: string;
}

/** One bar for each thing people did, with the number written beside it. The same as a table with `table`. */
@Component({
  selector: 'app-bars',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './bars.html',
  host: { class: 'block' },
})
export class Bars {
  readonly bars = input.required<Bar[]>();
  /** What a bar is: `Step`. */
  readonly kind = input.required<string>();
  /** 100% is this many people. */
  readonly whole = input.required<number>();
  /** Who they are: `Of those who saw it`. */
  readonly wholeText = input.required<string>();
  /** On one line each, for short names such as numbers. */
  readonly compact = input(false);
  readonly table = input(false);

  private readonly longest = computed(() => Math.max(this.whole(), ...this.bars().map(({ people }) => people), 1));
  protected readonly rows = computed(() =>
    this.bars().map((bar) => ({
      ...bar,
      count: count(bar.people),
      share: this.whole() ? percentText(percentage(bar.people, this.whole())) : '',
      width: (bar.people / this.longest()) * 100,
    })),
  );
}
