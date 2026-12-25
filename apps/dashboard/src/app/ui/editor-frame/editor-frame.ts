import { CdkScrollable } from '@angular/cdk/scrolling';
import { ChangeDetectionStrategy, Component, type ElementRef, input, viewChild } from '@angular/core';
import { Icon } from '../icon/icon';

/** The height of the bar at the top of the page, which covers what is under it. */
const TOP_BAR = 60;
/** A finger does not press twice at exactly the same spot. */
const NEAR = 8;

const isNear = (rect: DOMRect, { clientX, clientY }: MouseEvent) =>
  clientX >= rect.left - NEAR && clientX <= rect.right + NEAR && clientY >= rect.top - NEAR && clientY <= rect.bottom + NEAR;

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
  host: { class: '@container block min-w-0', '(pointermove)': 'pointerMoved($event)', '(pointerleave)': 'pointerLeft($event)' },
})
export class EditorFrame {
  /** What the list holds, such as `steps`, for the button back to it. */
  readonly listName = input.required<string>();
  /** What is edited now, such as `Step 2 of 3`. Null when nothing is. */
  readonly contentName = input<string | null>(null);

  private readonly row = viewChild.required<ElementRef<HTMLElement>>('row');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  /** Where something was that moved away from under the pointer, and how far the page and list were scrolled. */
  private movedFrom?: { rect: DOMRect; scrolled: string };

  /**
   * After a button in the list moved, such as one that reorders: scrolls the list, and then the page, so that it is
   * where it `was` again. Where there is no room for that, `isLeftBehind` is true for a press where it was.
   */
  holdInPlace(element: HTMLElement, was: DOMRect): void {
    const off = () => element.getBoundingClientRect().top - was.top;
    this.list().nativeElement.scrollTop += off();
    window.scrollBy(0, off());
    this.movedFrom = Math.abs(off()) < 4 ? undefined : { rect: was, scrolled: this.scrolled() };
  }

  /** A press that was meant for what has moved away, so what took its place must not react. */
  isLeftBehind(event: MouseEvent): boolean {
    // By keyboard, `detail` is 0 and there is no spot.
    if (!this.movedFrom || event.detail === 0) return false;
    const there = isNear(this.movedFrom.rect, event) && this.movedFrom.scrolled === this.scrolled();
    if (!there) this.movedFrom = undefined;
    return there;
  }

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

  protected pointerMoved(event: PointerEvent): void {
    if (this.movedFrom && !isNear(this.movedFrom.rect, event)) this.movedFrom = undefined;
  }

  /** A finger leaves every time it lifts, and its next press can still be meant for the same spot. */
  protected pointerLeft({ pointerType }: PointerEvent): void {
    if (pointerType === 'mouse') this.movedFrom = undefined;
  }

  private scrolled(): string {
    return `${window.scrollY} ${this.list().nativeElement.scrollTop}`;
  }

  protected showList(): void {
    const list = this.list().nativeElement;
    const chosen = list.querySelector<HTMLElement>('[aria-current]') ?? list.querySelector<HTMLElement>('button');
    chosen?.scrollIntoView({ block: 'center' });
    chosen?.focus({ preventScroll: true });
  }
}
