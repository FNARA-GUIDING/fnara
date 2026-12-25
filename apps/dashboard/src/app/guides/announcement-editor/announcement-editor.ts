import { ChangeDetectionStrategy, Component, computed, inject, viewChild } from '@angular/core';
import type { AnnouncementContent, Block, GuideDraft } from '@fnara/contracts';
import { BlockEditor } from '../../ui/block-editor/block-editor';
import { Panel } from '../../ui/panel/panel';
import { PictureDialog } from '../../ui/picture-dialog/picture-dialog';
import { type Draft, GuideEditor } from '../guide-editor';
import { OtherGuides } from '../other-guides';
import { type Banner, type Message, hasEndingButton, inFormat } from './announcement';

const SIZES: Record<Message['size'], string> = { small: 'Small', medium: 'Medium', large: 'Large' };
const POSITIONS: Record<Banner['position'], string> = { top: 'Top of the window', bottom: 'Bottom of the window' };
const MODES: Record<Banner['mode'], string> = { push: 'Makes room for itself', over: 'Covers the page' };
const COLORS: Record<Banner['color'], string> = { brand: 'Your color', info: 'Blue, for information', success: 'Green, for good news', warning: 'Yellow, for a warning', danger: 'Red, for a problem' };

/**
 * The widest a message shows a picture, for screens with two pixels in each direction: the widest one of the SDK
 * (`WIDTHS` in its `announcement.ts`, 640) without the padding on both sides (`.body` in its `layer.ts`, 18).
 * A banner shows them smaller, but can be turned into a message.
 */
const PICTURE_WIDTH = (640 - 2 * 18) * 2;

/** What an announcement says, and whether it is a message or a banner. Everything is in the draft, so the guide page saves it. */
@Component({
  selector: 'app-announcement-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BlockEditor, Panel, PictureDialog],
  providers: [OtherGuides],
  templateUrl: './announcement-editor.html',
  host: { class: '@container block min-w-0' },
})
export class AnnouncementEditor {
  protected readonly editor = inject(GuideEditor);
  protected readonly others = inject(OtherGuides);

  protected readonly sizes = Object.entries(SIZES);
  protected readonly positions = Object.entries(POSITIONS);
  protected readonly modes = Object.entries(MODES);
  protected readonly colors = Object.entries(COLORS);

  protected readonly content = computed((): AnnouncementContent => (this.editor.draft() as GuideDraft<'announcement'>).content);
  /** An old draft can be without blocks. */
  protected readonly blocks = computed(() => this.content().blocks ?? []);
  protected readonly canEnd = computed(() => hasEndingButton(this.content()));
  /** What it was before its format was changed. Nothing of a draft that was replaced comes back into the new one. */
  private readonly before = computed((): { content?: AnnouncementContent } => {
    this.editor.draftReplaced();
    return {};
  });

  private readonly pictures = viewChild.required(PictureDialog);
  protected readonly choosePicture = () => this.pictures().ask(PICTURE_WIDTH);

  protected setFormat(format: AnnouncementContent['format']): void {
    this.change((content) => {
      const before = this.before();
      const next = inFormat(content, format, before.content);
      if (next !== content) before.content = content;
      return next;
    });
  }

  protected setMessage(change: Partial<Omit<Message, 'format'>>): void {
    this.change((content) => (content.format === 'modal' ? { ...content, ...change } : content));
  }

  protected setBanner(change: Partial<Omit<Banner, 'format'>>): void {
    this.change((content) => (content.format === 'banner' ? { ...content, ...change } : content));
  }

  protected setBlocks(blocks: Block[]): void {
    this.change((content) => ({ ...content, blocks }));
  }

  protected setDismissible(dismissible: boolean): void {
    this.change((content) => ({ ...content, dismissible }));
  }

  private change(change: (content: AnnouncementContent) => AnnouncementContent): void {
    this.editor.change((draft) => ({ ...draft, content: change((draft as GuideDraft<'announcement'>).content) }) as Draft);
  }
}
