import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import type { EventDefinition, GuideDraft, ResourceCenterContent, ResourceSection } from '@fnara/contracts';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Callout } from '../../ui/callout/callout';
import { EditorFrame } from '../../ui/editor-frame/editor-frame';
import { Panel } from '../../ui/panel/panel';
import { type Draft, GuideEditor } from '../guide-editor';
import { OtherGuides } from '../other-guides';
import { PartList } from '../part-list/part-list';
import { Parts } from '../part-list/parts';
import { SectionFields } from './section-fields/section-fields';
import { MAX_SECTIONS, SECTION_KINDS, SECTION_TYPES, copySection, sectionName, sectionProblem } from './sections';

/** The sections of the resource center, and what holds for all of it. Everything is in the draft, so the guide page saves it. */
@Component({
  selector: 'app-resource-center-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Callout, EditorFrame, InputTextModule, Panel, PartList, SectionFields],
  providers: [OtherGuides],
  templateUrl: './resource-center-editor.html',
  host: { class: 'block min-w-0' },
})
export class ResourceCenterEditor {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly others = inject(OtherGuides);
  protected readonly editor = inject(GuideEditor);

  protected readonly content = computed((): ResourceCenterContent | undefined => (this.editor.draft() as GuideDraft<'resource_center'>).content);
  /** An old draft can be without sections. */
  private readonly all = computed(() => this.content()?.sections ?? []);
  protected readonly parts = new Parts<ResourceSection>(this.all, (change) => this.change((content) => ({ ...content, sections: change(content?.sections ?? []) })));

  protected readonly kinds = SECTION_KINDS;
  protected readonly types = SECTION_TYPES;
  protected readonly max = MAX_SECTIONS;
  protected readonly copy = copySection;
  protected readonly nameOf = sectionName;
  protected readonly problemOf = (section: ResourceSection) => sectionProblem(section, this.others.state() === 'ready' ? this.others.all() : undefined);
  protected readonly contentName = computed(() => (this.parts.selected() ? `Section ${this.parts.index() + 1} of ${this.all().length}` : null));
  /** Only one can be live in a workspace, so publishing this one would be refused. */
  protected readonly liveOne = computed(() => this.others.all().find(({ type, stage }) => type === 'resource_center' && stage === 'published')?.name);
  /** The search looks through articles and guides, and is not shown without them. */
  protected readonly canSearch = computed(() => this.all().some(({ type }) => type === 'articles' || type === 'flows'));

  // Only suggestions: without them, names are typed.
  private readonly eventList = resource({
    loader: ({ abortSignal }) => this.api.get<EventDefinition[]>(this.current.apiPath('/people/events'), { signal: abortSignal }),
  });
  protected readonly events = computed(() => (this.eventList.hasValue() ? this.eventList.value() : []));

  protected set(change: Partial<ResourceCenterContent>): void {
    this.change((content) => ({ ...content, ...change }));
  }

  protected setButton(change: Partial<ResourceCenterContent['button']>): void {
    this.change((content) => ({ ...content, button: { ...content.button, ...change } }));
  }

  /** What may be left out is not saved while it is empty. */
  protected setSubtitle(subtitle: string): void {
    this.change((content) => {
      const next: ResourceCenterContent = { ...content, subtitle };
      if (!subtitle.trim()) delete next.subtitle;
      return next;
    });
  }

  private change(change: (content: ResourceCenterContent) => ResourceCenterContent): void {
    this.editor.change((draft) => ({ ...draft, content: change((draft as GuideDraft<'resource_center'>).content) }) as Draft);
  }
}
