import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { ChecklistItem, ElementTarget, EventDefinition } from '@fnara/contracts';
import { linkUrlSchema } from '@fnara/contracts/schemas';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { ElementInput, noElement } from '../../../ui/element-input/element-input';
import { EventField } from '../../event-field/event-field';
import { GuideLink } from '../../guide-link/guide-link';
import { OtherGuides } from '../../other-guides';
import { complete } from '../items';

type Action = ChecklistItem['action'];
type DoneWhen = ChecklistItem['doneWhen'];

const ACTIONS: Record<Action['type'], string> = { none: 'Nothing', start_flow: 'Start a guide', open_page: 'Open a page' };
const DONE_WHEN: Record<DoneWhen['type'], string> = {
  item_clicked: 'They click this item',
  flow_completed: 'They finish a guide',
  event: 'Your site sends an event',
  element_clicked: 'They click an element on the page',
};

/** What one item says, what a click on it does, and when it is ticked off. */
@Component({
  selector: 'app-item-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ElementInput, EventField, GuideLink, InputTextModule, TextareaModule],
  templateUrl: './item-fields.html',
  host: { class: 'grid gap-4' },
})
export class ItemFields {
  readonly item = input.required<ChecklistItem, ChecklistItem>({ transform: complete });
  readonly events = input.required<EventDefinition[]>();
  readonly changed = output<Partial<ChecklistItem>>();

  private readonly others = inject(OtherGuides);
  protected readonly actions = Object.entries(ACTIONS);
  protected readonly ways = Object.entries(DONE_WHEN);
  protected readonly wrongPage = computed(() => {
    const { action } = this.item();
    return action.type === 'open_page' && action.url !== '' && !linkUrlSchema.safeParse(action.url).success;
  });
  /** Closing an announcement does not complete it. */
  protected readonly waitsForAnnouncement = computed(() => {
    const { doneWhen } = this.item();
    return doneWhen.type === 'flow_completed' && this.others.all().some(({ id, type }) => id === doneWhen.flowId && type === 'announcement');
  });

  protected act(type: Action['type']): void {
    if (type === 'open_page') this.changed.emit({ action: { type, url: '', newTab: false } });
    else if (type === 'start_flow') this.changed.emit({ action: { type, flowId: '' } });
    else this.changed.emit({ action: { type } });
  }

  protected finish(type: DoneWhen['type']): void {
    const { action } = this.item();
    if (type === 'event') this.changed.emit({ doneWhen: { type, name: '' } });
    else if (type === 'element_clicked') this.changed.emit({ doneWhen: { type, element: noElement() } });
    else if (type === 'flow_completed') {
      // Most often the guide that the item starts. A resource center can never be finished.
      const flowId = action.type === 'start_flow' ? action.flowId : '';
      const endless = this.others.all().some((guide) => guide.id === flowId && guide.type === 'resource_center');
      this.changed.emit({ doneWhen: { type, flowId: endless ? '' : flowId } });
    }
    else this.changed.emit({ doneWhen: { type } });
  }

  protected openPage(change: { url?: string; newTab?: boolean }): void {
    const { action } = this.item();
    if (action.type === 'open_page') this.changed.emit({ action: { ...action, ...change } });
  }

  protected start(flowId: string): void {
    this.changed.emit({ action: { type: 'start_flow', flowId } });
  }

  protected waitFor(flowId: string): void {
    this.changed.emit({ doneWhen: { type: 'flow_completed', flowId } });
  }

  protected waitForEvent(name: string): void {
    this.changed.emit({ doneWhen: { type: 'event', name } });
  }

  protected waitForClick(element: ElementTarget): void {
    this.changed.emit({ doneWhen: { type: 'element_clicked', element } });
  }

  /** What may be left out is not saved while it is empty. */
  protected explain(text: string): void {
    this.changed.emit({ text: text.trim() ? text : undefined } as Partial<ChecklistItem>);
  }
}
