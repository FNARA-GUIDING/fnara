import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { ElementTarget, EventDefinition, Trigger } from '@fnara/contracts';
import { InputTextModule } from 'primeng/inputtext';
import { ElementInput, noElement } from '../../../ui/element-input/element-input';

const KINDS: Record<Trigger['type'], string> = {
  page_load: 'When the page opens',
  event: 'When your site sends an event',
  click: 'When they click an element',
  element: 'When an element appears',
  manual: 'Only from another guide, a link or your code',
};

/** What starts a guide. */
@Component({
  selector: 'app-trigger-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ElementInput, InputTextModule],
  templateUrl: './trigger-field.html',
  host: { class: 'grid gap-4' },
})
export class TriggerField {
  readonly trigger = input.required<Trigger>();
  /** What the site has sent, to choose from. */
  readonly events = input.required<EventDefinition[]>();
  readonly changed = output<Trigger>();

  protected readonly kinds = Object.entries(KINDS);
  protected readonly isNewEvent = computed(() => {
    const trigger = this.trigger();
    return trigger.type === 'event' && this.events().length > 0 && trigger.name.trim() !== '' && !this.events().some(({ name }) => name === trigger.name);
  });
  protected readonly element = computed(() => {
    const trigger = this.trigger();
    return 'element' in trigger ? trigger.element : null;
  });

  protected choose(type: Trigger['type']): void {
    if (type === 'event') this.changed.emit({ type, name: '' });
    else if (type === 'click' || type === 'element') this.changed.emit({ type, element: this.element() ?? noElement() });
    else this.changed.emit({ type });
  }

  protected setElement(element: ElementTarget): void {
    const { type } = this.trigger();
    if (type === 'click' || type === 'element') this.changed.emit({ type, element });
  }
}
