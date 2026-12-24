import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { Panel } from '../../ui/panel/panel';

/** A panel around a chart, with a button that shows it as a table: `<app-chart-panel #panel><app-bars [table]="panel.table()" /></app-chart-panel>`. */
@Component({
  selector: 'app-chart-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Panel],
  templateUrl: './chart-panel.html',
  host: { class: 'block min-w-0' },
})
export class ChartPanel {
  readonly heading = input.required<string>();
  /** What is counted. */
  readonly text = input<string>();
  readonly table = signal(false);
}
