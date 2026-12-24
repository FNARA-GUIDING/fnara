import { CdkScrollable } from '@angular/cdk/scrolling';
import { ChangeDetectionStrategy, Component, type ElementRef, input, viewChild } from '@angular/core';
import { Icon } from '../icon/icon';

/** The height of the bar at the top of the page, which covers what is under it. */
const TOP_BAR = 60;

/**
 * The frame of a guide editor. `frameList` is the list at the start, such as the steps of a tour. What has no slot
 * goes in the middle. `frameSide` is at the end and takes no room while it is empty.
 *
 * On a wide screen the list stays in view and scrolls by itself. On a narrow one everything is stacked: call
 * `showContent()` when the person chooses something in the list, and they get a button that leads back to it.
 * The list marks what is chosen with `aria-current`.
 */
@Component({
  selector: 'app-editor-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CdkScrollable, Icon],
  templateUrl: './editor-frame.html',
  host: { class: '@container block min-w-0' },
})
export class EditorFrame {
  /** What the list holds, such as `steps`, for the button back to it. */
  readonly listName = input.required<string>();
  /** What is edited now, such as `Step 2 of 3`. Null when nothing is. */
  readonly contentName = input<string | null>(null);

  private readonly row = viewChild.required<ElementRef<HTMLElement>>('row');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  /**
   * Brings the editor into view. When it is under the list, it also gets the focus, so that the keyboard and screen
   * readers go along, and the answer is true. Nothing is animated, so it suits those who want less motion.
   */
  showContent(): boolean {
    const content = this.content().nativeElement;
    const stacked = getComputedStyle(this.row().nativeElement).flexDirection === 'column';
    if (stacked || content.getBoundingClientRect().top < TOP_BAR) content.scrollIntoView({ block: 'start' });
    if (stacked) content.focus({ preventScroll: true });
    return stacked;
  }

  protected showList(): void {
    const list = this.list().nativeElement;
    const chosen = list.querySelector<HTMLElement>('[aria-current]') ?? list.querySelector<HTMLElement>('button');
    chosen?.scrollIntoView({ block: 'center' });
    chosen?.focus({ preventScroll: true });
  }
}
