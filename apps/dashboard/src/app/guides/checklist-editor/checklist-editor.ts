import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import type { ChecklistContent, ChecklistItem, EventDefinition, GuideDraft } from '@fnara/contracts';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { EditorFrame } from '../../ui/editor-frame/editor-frame';
import { Panel } from '../../ui/panel/panel';
import { type Draft, GuideEditor } from '../guide-editor';
import { OtherGuides } from '../other-guides';
import { PartList } from '../part-list/part-list';
import { Parts } from '../part-list/parts';
import { ItemFields } from './item-fields/item-fields';
import { MAX_ITEMS, copyItem, itemName, itemProblem, newItem } from './items';

/** The items of a checklist, and what holds for the whole list. Everything is in the draft, so the guide page saves it. */
@Component({
  selector: 'app-checklist-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EditorFrame, InputTextModule, ItemFields, Panel, PartList, TextareaModule],
  providers: [OtherGuides],
  templateUrl: './checklist-editor.html',
  host: { class: 'block min-w-0' },
})
export class ChecklistEditor {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly others = inject(OtherGuides);
  protected readonly editor = inject(GuideEditor);

  protected readonly content = computed((): ChecklistContent | undefined => (this.editor.draft() as GuideDraft<'checklist'>).content);
  /** An old draft can be without items. */
  private readonly all = computed(() => this.content()?.items ?? []);
  protected readonly parts = new Parts<ChecklistItem>(this.all, (change) => this.change((content) => ({ ...content, items: change(content?.items ?? []) })));

  protected readonly kinds = [{ label: 'Item', icon: 'checklist' as const, make: newItem }];
  protected readonly max = MAX_ITEMS;
  protected readonly copy = copyItem;
  protected readonly nameOf = itemName;
  protected readonly problemOf = (item: ChecklistItem) => itemProblem(item, this.others.state() === 'ready' ? this.others.all() : undefined);
  protected readonly contentName = computed(() => (this.parts.selected() ? `Item ${this.parts.index() + 1} of ${this.all().length}` : null));

  // Only suggestions: without them, names are typed.
  private readonly eventList = resource({
    loader: ({ abortSignal }) => this.api.get<EventDefinition[]>(this.current.apiPath('/people/events'), { signal: abortSignal }),
  });
  protected readonly events = computed(() => (this.eventList.hasValue() ? this.eventList.value() : []));

  protected set(change: Partial<ChecklistContent>): void {
    this.change((content) => ({ ...content, ...change }));
  }

  /** What may be left out is not saved while it is empty. */
  protected explain(text: string): void {
    this.change((content) => {
      const next = { ...content, text };
      if (!text.trim()) delete (next as ChecklistContent).text;
      return next;
    });
  }

  private change(change: (content: ChecklistContent) => ChecklistContent): void {
    // An old draft can lack a part, and is not saved without it.
    const empty: ChecklistContent = { title: '', corner: 'bottom-right', items: [], finishedMessage: '' };
    this.editor.change((draft) => ({ ...draft, content: change({ ...empty, ...(draft as GuideDraft<'checklist'>).content }) }) as Draft);
  }
}
