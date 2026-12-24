import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconTile } from '../icon/icon-tile';
import type { IconName } from '../icon/icons';
import type { Tone } from '../tone';

/** One line of a list in a flush panel: `<ul><li appListRow>`. What is inside the element goes to its end, or below on phones. */
@Component({
  selector: 'li[appListRow]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconTile, RouterLink],
  templateUrl: './list-row.html',
  host: { class: 'flex flex-wrap items-center gap-3.5 border-t border-line px-5 py-3.5 first:border-t-0' },
})
export class ListRow {
  readonly icon = input.required<IconName>();
  readonly tone = input<Tone>('primary');
  readonly heading = input.required<string>();
  readonly text = input<string>();
  readonly link = input<string>();
}
