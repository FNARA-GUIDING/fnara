import { ChangeDetectionStrategy, Component, booleanAttribute, input } from '@angular/core';

/** A white box with a heading. Put `panelEnd` on what belongs at the end of the heading. */
@Component({
  selector: 'app-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './panel.html',
  host: { class: 'block min-w-0 rounded-lg border border-line bg-surface' },
})
export class Panel {
  readonly heading = input<string>();
  readonly large = input(false, { transform: booleanAttribute });
  /** No space around the content, for rows and tables. */
  readonly flush = input(false, { transform: booleanAttribute });
}
