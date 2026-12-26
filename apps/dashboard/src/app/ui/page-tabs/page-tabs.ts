import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/** The sections of a page, each with its own address. */
@Component({
  selector: 'app-page-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './page-tabs.html',
})
export class PageTabs {
  /** For screen readers, such as `Guide sections`. */
  readonly label = input.required<string>();
  /** The address of the page. The first tab usually has an empty path. */
  readonly at = input.required<string>();
  readonly tabs = input.required<readonly { path: string; label: string }[]>();
}
