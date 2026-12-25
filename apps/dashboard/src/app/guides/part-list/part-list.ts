import { LiveAnnouncer } from '@angular/cdk/a11y';
import { type CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { DOUBLE_PRESS_MS } from '../../ui/double-press';
import { EditorFrame } from '../../ui/editor-frame/editor-frame';
import { Icon } from '../../ui/icon/icon';
import type { IconName } from '../../ui/icon/icons';
import { Menu, type MenuEntry } from '../../ui/menu/menu';
import { Panel } from '../../ui/panel/panel';
import { type Toast, Toasts } from '../../ui/toasts/toasts';
import type { Parts } from './parts';

/** Something that can be added. */
export interface PartKind<T> {
  label: string;
  icon: IconName;
  make: () => T;
}

/**
 * The hotspots or questions of a guide, at the start of an `app-editor-frame`: choose, add, duplicate, delete with
 * Undo, and reorder by dragging or with arrows. It works like the steps in the tour editor.
 */
@Component({
  selector: 'app-part-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DragDropModule, Icon, Menu, Panel],
  templateUrl: './part-list.html',
  host: { class: 'block min-w-0' },
})
export class PartList<T extends { id: string }> {
  readonly parts = input.required<Parts<T>>();
  readonly heading = input.required<string>();
  /** What one is called, such as `question`. */
  readonly noun = input.required<string>();
  /** With more than one, a menu asks which. */
  readonly kinds = input.required<PartKind<T>[]>();
  /** Everything it holds, under new ids. */
  readonly copy = input.required<(part: T) => T>();
  readonly nameOf = input.required<(part: T) => string>();
  /** What is missing before it can be published. */
  readonly problemOf = input.required<(part: T) => string | undefined>();
  readonly max = input.required<number>();
  /** Changes when the draft was replaced, such as by a teammate's newer one. */
  readonly version = input.required<number>();

  private readonly frame = inject(EditorFrame);
  private readonly toasts = inject(Toasts);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  protected readonly all = computed(() => this.parts().all());
  protected readonly isFull = computed(() => this.all().length >= this.max());
  protected readonly title = computed(() => this.noun()[0]!.toUpperCase() + this.noun().slice(1));
  protected readonly entries = computed<MenuEntry[][]>(() => [this.kinds().map(({ label, icon, make }) => ({ label, icon, run: () => this.insert(make()) }))]);

  /** The time stamp of the press that deleted the last one. */
  private deletedAt = -Infinity;
  /** The arrow of the last press, when that was one. */
  private arrow?: -1 | 1;
  /** The last one that was deleted, and the toast that can bring it back. */
  private deleted?: { id: string; toast: Toast };

  constructor() {
    // The toast outlives this tab and the draft it was made on. Its Undo must not reach another one.
    effect((onCleanup) => {
      this.version();
      onCleanup(() => this.withdrawUndo());
    });
    // Nor may it go over the limit, or bring back one that is already back.
    effect(() => {
      if (this.isFull() || this.all().some(({ id }) => id === this.deleted?.id)) this.withdrawUndo();
    });
  }

  /** By the person, in the list. Its editor comes into view. */
  protected choose(id: string, event: MouseEvent): void {
    if (this.isStray(event)) return;
    this.parts().select(id);
    this.afterRender(() => this.frame.showContent());
  }

  protected add(event: MouseEvent): void {
    if (!this.isStray(event)) this.insert(this.kinds()[0]!.make());
  }

  protected duplicate(event: MouseEvent): void {
    if (this.isStray(event)) return;
    const index = this.parts().index() + 1;
    this.parts().insert(index, this.copy()(this.parts().selected()!));
    this.focusRow(index);
  }

  protected remove(event: MouseEvent): void {
    if (this.isStray(event)) return;
    // Losing a second one loses work, so this does not rest on `detail` alone. Key presses have 0 there.
    if (event.detail > 0 && event.timeStamp - this.deletedAt < DOUBLE_PRESS_MS) return;
    this.deletedAt = event.timeStamp;
    const parts = this.parts();
    const part = parts.selected()!;
    const index = parts.index();
    parts.remove(part.id);
    this.focusRow(Math.min(index, this.all().length - 1));
    const toast = this.toasts.show(`${this.title()} ${index + 1} deleted`, () => {
      parts.insert(index, part);
      this.focusRow(index);
    });
    this.deleted = { id: part.id, toast };
  }

  /** With the arrow buttons of the chosen one. The pressed one stays where it is, so it can be pressed again. */
  protected move(by: -1 | 1, event: MouseEvent): void {
    // A double click on an arrow moves twice. One that began on something else must not move anything.
    if (this.isStray(event, by)) return;
    const arrow = (of: -1 | 1) => this.host.querySelector<HTMLElement>(`[data-move="${of < 0 ? 'up' : 'down'}"] button`)!;
    const was = arrow(by).getBoundingClientRect();
    const from = this.parts().index();
    const to = from + by;
    this.reorder(from, to);
    // At the end of the list the other arrow is the one that still works.
    const isAtEnd = by < 0 ? to === 0 : to === this.all().length - 1;
    this.afterRender(() => {
      this.frame.holdInPlace(arrow(by), was, event.timeStamp);
      const next = arrow(isAtEnd ? (-by as -1 | 1) : by);
      // Moving the element can take the focus away.
      next.focus({ preventScroll: true });
      // By keyboard, it is followed also where the arrow could not be held in place.
      if (event.detail === 0) next.closest('li')!.scrollIntoView({ block: 'nearest' });
    });
  }

  protected drop({ previousIndex, currentIndex }: CdkDragDrop<unknown>): void {
    if (previousIndex !== currentIndex) this.reorder(previousIndex, currentIndex);
  }

  /** At the end. On a narrow screen the focus goes on to its editor. Beside the list, it goes to its row. */
  private insert(part: T): void {
    const index = this.all().length;
    this.parts().insert(index, part);
    this.afterRender(() => {
      if (!this.frame.showContent()) this.focusNow(index);
    });
  }

  private reorder(from: number, to: number): void {
    this.parts().move(from, to);
    void this.announcer.announce(`${this.title()} moved to position ${to + 1} of ${this.all().length}`);
  }

  private withdrawUndo(): void {
    if (this.deleted) this.toasts.withdraw(this.deleted.toast);
  }

  private focusRow(index: number): void {
    this.afterRender(() => this.focusNow(index));
  }

  /** Without any left, on the button that adds one. */
  private focusNow(index: number): void {
    (this.host.querySelectorAll<HTMLElement>('[data-part]')[index] ?? this.host.querySelector<HTMLElement>('[data-add] button'))?.focus();
  }

  /**
   * A press that was aimed at something else: the second of a double click, which would hit what moved under the
   * pointer, or one where a move arrow was before. A key press is never one.
   */
  private isStray(event: MouseEvent, arrow?: -1 | 1): boolean {
    const again = event.detail > 1 && (arrow === undefined || arrow !== this.arrow);
    // Asked for every press, so that a double click uses up the spot too.
    const leftBehind = this.frame.isLeftBehind(event);
    const stray = again || leftBehind;
    if (!stray) this.arrow = arrow;
    return stray;
  }

  /** Once the change is on the page. */
  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}
