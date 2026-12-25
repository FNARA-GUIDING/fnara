import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import type { ElementTarget, EventDefinition, Trigger } from '@fnara/contracts';
import { InputTextModule } from 'primeng/inputtext';
import { StudioPick } from '../../studio/studio-pick/studio-pick';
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
  imports: [ElementInput, InputTextModule, StudioPick],
  templateUrl: './trigger-field.html',
  host: { class: 'grid gap-4' },
})
export class TriggerField {
  /** A model, so that the next event builds on this one also when the page was not drawn in between. */
  readonly trigger = model.required<Trigger>();
  /** What the site has sent, to choose from. */
  readonly events = input.required<EventDefinition[]>();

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
    if (type === 'event') this.trigger.set({ type, name: '' });
    else if (type === 'click' || type === 'element') this.trigger.set({ type, element: this.element() ?? noElement() });
    else this.trigger.set({ type });
  }

  /** A key can still reach the field of a trigger that was just changed, before the page has removed it. */
  protected name(name: string): void {
    if (this.trigger().type === 'event') this.trigger.set({ type: 'event', name });
  }

  /** On the latest trigger: the element field can belong to one that was just changed. */
  protected setElement(element: ElementTarget): void {
    const { type } = this.trigger();
    if (type === 'click' || type === 'element') this.trigger.set({ type, element });
  }
}
