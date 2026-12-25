import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import type { ElementTarget, EventDefinition, Selector, Trigger } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { StudioPick } from '../../studio/studio-pick/studio-pick';
import { targetName } from '../target-name';

const KINDS: Record<Trigger['type'], string> = {
  page_load: 'When the page opens',
  event: 'When your site sends an event',
  click: 'When they click an element',
  element: 'When an element appears',
  manual: 'Only from another guide, a link or your code',
};

/** Those that are written in one field. `role` takes two, and comes from picking the element on the page. */
const FIND_BY: { kind: Exclude<Selector['kind'], 'role'>; label: string; example: string }[] = [
  { kind: 'css', label: 'CSS selector', example: '#new-trip' },
  { kind: 'text', label: 'Text', example: 'New trip' },
  { kind: 'testid', label: 'data-testid', example: 'new-trip' },
];

const nothing = (): ElementTarget => ({ selectors: [], grade: 'missing' });

const isSelector = (css: string) => {
  try {
    document.createDocumentFragment().querySelector(css);
    return true;
  } catch {
    return false;
  }
};

/** What starts a guide. */
@Component({
  selector: 'app-trigger-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, InputTextModule, StudioPick],
  templateUrl: './trigger-field.html',
  host: { class: 'grid gap-4' },
})
export class TriggerField {
  /** A model, so that the next event builds on this one also when the page was not drawn in between. */
  readonly trigger = model.required<Trigger>();
  /** What the site has sent, to choose from. */
  readonly events = input.required<EventDefinition[]>();

  protected readonly kinds = Object.entries(KINDS);
  protected readonly findBy = FIND_BY;
  protected readonly isNewEvent = computed(() => {
    const trigger = this.trigger();
    return trigger.type === 'event' && this.events().length > 0 && trigger.name.trim() !== '' && !this.events().some(({ name }) => name === trigger.name);
  });
  private readonly target = computed(() => {
    const trigger = this.trigger();
    return 'element' in trigger ? trigger.element : null;
  });
  /** An element that was picked on the page has several selectors: it is shown, not taken apart. */
  protected readonly picked = computed(() => {
    const target = this.target();
    return target && (target.selectors.length > 1 || target.selectors[0]?.kind === 'role') ? targetName(target) : undefined;
  });
  protected readonly selector = computed(() => {
    const target = this.target();
    if (!target) return null;
    const { kind, value } = target.selectors[0] ?? { kind: 'css', value: '' };
    return { kind, value, example: FIND_BY.find((entry) => entry.kind === kind)?.example, wrong: kind === 'css' && value.trim() !== '' && !isSelector(value) };
  });

  protected choose(type: Trigger['type']): void {
    if (type === 'event') this.trigger.set({ type, name: '' });
    else if (type === 'click' || type === 'element') this.trigger.set({ type, element: this.target() ?? nothing() });
    else this.trigger.set({ type });
  }

  protected find(kind: Selector['kind'], value: string): void {
    // Nobody looked at the page, so we cannot promise more.
    this.setElement({ selectors: [{ kind, value } as Selector], grade: 'fragile' });
  }

  /** A key can still reach the field of a trigger that was just changed, before the page has removed it. */
  protected name(name: string): void {
    if (this.trigger().type === 'event') this.trigger.set({ type: 'event', name });
  }

  /** The kind as it is now: the one on the page can be a moment old. */
  protected write(value: string): void {
    const selector = this.selector();
    if (selector) this.find(selector.kind, value);
  }

  protected forget(): void {
    this.setElement(nothing());
  }

  private setElement(element: ElementTarget): void {
    const { type } = this.trigger();
    if (type === 'click' || type === 'element') this.trigger.set({ type, element });
  }
}
