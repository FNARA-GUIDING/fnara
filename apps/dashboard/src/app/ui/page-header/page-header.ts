import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The title of a page. What is inside the element are its buttons. */
@Component({
  selector: 'app-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './page-header.html',
  host: { class: 'mb-6 flex flex-wrap items-start justify-between gap-4' },
})
export class PageHeader {
  readonly heading = input.required<string>();
  readonly text = input<string>();
}
