import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ICONS, type IconName } from './icons';

/** Decoration only: the text or `aria-label` next to it says what it means. */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icon.html',
  host: { class: 'block flex-none' },
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(18);

  protected readonly path = computed(() => ICONS[this.name()]);
}
