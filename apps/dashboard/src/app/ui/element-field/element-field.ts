import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { ElementTarget, Selector } from '@fnara/contracts';
import { Badge } from '../badge/badge';
import { IconTile } from '../icon/icon-tile';
import { GRADES } from './grades';

const describe = (selector: Selector): string => {
  if (selector.kind === 'role' && selector.name) return `“${selector.name}” ${selector.value}`;
  return selector.kind === 'text' ? `“${selector.value}”` : selector.value;
};

let count = 0;

/** Shows which element of the customer's site is chosen. The screen that uses it opens the picker on `(pick)`. */
@Component({
  selector: 'app-element-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, IconTile],
  templateUrl: './element-field.html',
  host: { class: 'field' },
})
export class ElementField {
  readonly label = input('Points at');
  readonly target = input<ElementTarget | null>();
  readonly emptyLabel = input('Choose an element');
  readonly emptyHint = input('Pick it from your site');
  readonly pick = output();

  protected readonly id = `element-field-${++count}`;
  protected readonly chosen = computed(() => {
    const target = this.target();
    // The best selector that a person can read, else the best one.
    const selector = target?.selectors.find(({ kind }) => kind === 'role' || kind === 'text') ?? target?.selectors[0];
    return target && selector ? { name: describe(selector), grade: GRADES[target.grade] } : null;
  });
}
