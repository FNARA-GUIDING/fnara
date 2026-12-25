import { ChangeDetectionStrategy, Component, computed, inject, viewChild } from '@angular/core';
import type { GuideDraft, Hotspot } from '@fnara/contracts';
import { BlockEditor } from '../../ui/block-editor/block-editor';
import { EditorFrame } from '../../ui/editor-frame/editor-frame';
import { ElementInput, noElement } from '../../ui/element-input/element-input';
import { Panel } from '../../ui/panel/panel';
import { PictureDialog } from '../../ui/picture-dialog/picture-dialog';
import { type Draft, GuideEditor } from '../guide-editor';
import { OtherGuides } from '../other-guides';
import { PartList } from '../part-list/part-list';
import { Parts } from '../part-list/parts';
import { MAX_HOTSPOTS, copyHotspot, hotspotName, hotspotProblem, newHotspot } from './hotspots';

const SIDES: Record<Hotspot['side'], string> = { top: 'Above', bottom: 'Below', left: 'Left', right: 'Right' };

/** The width of a tip in the SDK (`TIP_WIDTH` in its `hotspots.ts`, 300) without its padding (18), for two pixels in each direction. */
const PICTURE_WIDTH = (300 - 2 * 18) * 2;

/** The hotspots of a guide: where each one is, how it looks and what its tip says. Everything is in the draft. */
@Component({
  selector: 'app-hotspot-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BlockEditor, EditorFrame, ElementInput, Panel, PartList, PictureDialog],
  providers: [OtherGuides],
  templateUrl: './hotspot-editor.html',
  host: { class: 'block min-w-0' },
})
export class HotspotEditor {
  protected readonly editor = inject(GuideEditor);
  protected readonly others = inject(OtherGuides);

  /** An old draft can be without hotspots. */
  private readonly all = computed(() => (this.editor.draft() as GuideDraft<'hotspot'>).content?.hotspots ?? []);
  protected readonly parts = new Parts<Hotspot>(this.all, (change) =>
    this.editor.change((draft) => {
      const { content } = draft as GuideDraft<'hotspot'>;
      return { ...draft, content: { ...content, hotspots: change(content?.hotspots ?? []) } } as Draft;
    }),
  );

  protected readonly sides = Object.entries(SIDES);
  protected readonly kinds = [{ label: 'Hotspot', icon: 'hotspot' as const, make: newHotspot }];
  protected readonly max = MAX_HOTSPOTS;
  protected readonly copy = copyHotspot;
  protected readonly nameOf = hotspotName;
  protected readonly problemOf = hotspotProblem;
  /** An old draft can have a hotspot without an element or blocks. */
  protected readonly element = computed(() => this.parts.selected()?.element ?? noElement());
  protected readonly blocks = computed(() => this.parts.selected()?.blocks ?? []);
  protected readonly contentName = computed(() => (this.parts.selected() ? `Hotspot ${this.parts.index() + 1} of ${this.all().length}` : null));
  protected readonly hasTitle = computed(() => this.blocks().some((block) => block.type === 'heading' && block.text.trim()));

  private readonly pictures = viewChild.required(PictureDialog);
  protected readonly choosePicture = () => this.pictures().ask(PICTURE_WIDTH);
}
