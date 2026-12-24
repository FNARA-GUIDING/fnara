import { ChangeDetectionStrategy, Component, computed, input, viewChild } from '@angular/core';
import type { MenuItem } from 'primeng/api';
import { Menu as PrimeMenu, MenuModule } from 'primeng/menu';
import { Icon } from '../icon/icon';
import type { IconName } from '../icon/icons';

export interface MenuEntry {
  label: string;
  icon: IconName;
  /** The one that is chosen now. */
  current?: boolean;
  /** It takes something away for good. */
  danger?: boolean;
  run: () => void;
}

/** Opens at a button: `<button aria-haspopup="menu" (click)="menu.toggle($event)">` and `<app-menu #menu [groups]="…" />`. */
@Component({
  selector: 'app-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, MenuModule],
  templateUrl: './menu.html',
})
export class Menu {
  /** With a line between them. */
  readonly groups = input.required<MenuEntry[][]>();
  /** A line of text on top. */
  readonly heading = input<string>();

  private readonly menu = viewChild.required(PrimeMenu);
  private opener?: HTMLElement;

  protected readonly items = computed<MenuItem[]>(() =>
    this.groups().flatMap((group, index) => [
      ...(index > 0 ? [{ separator: true }] : []),
      ...group.map(({ label, icon, current, danger, run }) => ({
        label: current ? `${label}, current` : label,
        text: label,
        icon,
        current,
        danger,
        command: () => {
          // A dialog that opens now gives the focus back to the button, because the menu is gone by then.
          this.opener?.focus();
          run();
        },
      })),
    ]),
  );

  toggle(event: Event): void {
    this.opener = event.currentTarget as HTMLElement;
    this.menu().toggle(event);
  }

  /** PrimeNG waits for an arrow key, so somebody who opens the menu by keyboard would not see where the focus is. */
  protected startAtFirstItem(): void {
    if (document.activeElement?.matches(':focus-visible')) this.menu().changeFocusedOptionIndex(0);
  }
}
