import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, booleanAttribute, computed, effect, inject, input, model, output, signal } from '@angular/core';
import type { Block, ButtonAction, OpenPageAction } from '@fnara/contracts';
import { linkUrlSchema, youtubeUrlSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { newId } from '../../core/new-id';
import { Icon } from '../icon/icon';
import type { IconName } from '../icon/icons';
import { Menu, type MenuEntry } from '../menu/menu';
import type { ChosenPicture } from '../picture-dialog/picture-dialog';
import { Toasts, type Toast } from '../toasts/toasts';

type BlockType = Block['type'];
type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;

const KINDS: Record<BlockType, { label: string; icon: IconName }> = {
  heading: { label: 'Title', icon: 'heading' },
  text: { label: 'Text', icon: 'text' },
  image: { label: 'Picture', icon: 'picture' },
  video: { label: 'Video', icon: 'video' },
  button: { label: 'Button', icon: 'pointer' },
  divider: { label: 'Line', icon: 'line' },
};

const ACTIONS: { type: ButtonAction['type']; label: string }[] = [
  { type: 'next', label: 'Next step' },
  { type: 'done', label: 'Finish' },
  { type: 'close', label: 'Close' },
  { type: 'open_page', label: 'Open a page' },
  { type: 'start_flow', label: 'Start another guide' },
];

/** The most that `tourBlocksSchema` takes. */
const MAX_BLOCKS = 20;

const insertAt = (blocks: Block[], index: number, block: Block) => [...blocks.slice(0, index), block, ...blocks.slice(index)];

/** What a message holds: titles, texts, pictures, videos, buttons and lines, in order. */
@Component({
  selector: 'app-block-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Icon, InputTextModule, Menu, TextareaModule],
  templateUrl: './block-editor.html',
  host: { class: 'grid gap-2' },
})
export class BlockEditor {
  readonly blocks = model.required<Block[]>();
  /** The id of the message the blocks belong to. Undo and a picture that is still being chosen end when it changes. */
  readonly message = input.required<string>();
  /** Only tours have a next step. */
  readonly tour = input(false, { transform: booleanAttribute });
  /** What a button can start. */
  readonly guides = input<{ id: string; name: string }[]>([]);
  /** Whether `guides` is all there is, still on its way, or could not be loaded. */
  readonly guidesState = input<'ready' | 'loading' | 'failed'>('ready');
  /** The person asks to load `guides` again. */
  readonly retryGuides = output<void>();
  /**
   * Asks for a picture and its description, or null when the person changes their mind. When it rejects, the block
   * says that it failed. Without it, no pictures can be added.
   */
  readonly choosePicture = input<() => Promise<ChosenPicture | null>>();

  private readonly toasts = inject(Toasts);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  protected readonly kinds = KINDS;
  protected readonly maxBlocks = MAX_BLOCKS;
  /** The block whose fields show. */
  readonly openId = signal<string | null>(null);
  /** The block whose picture could not be added. */
  protected readonly failedPicture = signal<string | null>(null);
  /** The last block that was removed, and the toast that can bring it back. */
  private removed?: { id: string; toast: Toast };
  protected readonly isListed = (flowId: string) => this.guides().some(({ id }) => id === flowId);
  protected readonly actions = computed(() => ACTIONS.filter(({ type }) => type !== 'next' || this.tour()));
  protected readonly menuItems = computed<MenuEntry[][]>(() => [
    (Object.keys(KINDS) as BlockType[])
      .filter((type) => type !== 'image' || this.choosePicture())
      .map((type) => ({ label: KINDS[type].label, icon: KINDS[type].icon, run: () => this.add(type) })),
  ]);

  constructor() {
    // The toast outlives the message on screen. Its Undo must not reach another message or a closed editor.
    effect((onCleanup) => {
      this.message();
      onCleanup(() => this.withdrawUndo());
    });
    // Nor may it go over the limit, or bring back a block that is already back.
    effect(() => {
      const blocks = this.blocks();
      if (blocks.length >= MAX_BLOCKS || blocks.some(({ id }) => id === this.removed?.id)) this.withdrawUndo();
    });
  }

  protected readonly isYoutube = (url: string) => youtubeUrlSchema.safeParse(url).success;
  protected readonly isLink = (url: string) => linkUrlSchema.safeParse(url).success;

  protected summary(block: Block): string {
    switch (block.type) {
      case 'heading':
      case 'text':
        return block.text;
      case 'image':
        return block.alt;
      case 'video':
        return block.url;
      case 'button':
        return block.label;
      case 'divider':
        return '';
    }
  }

  protected edit<B extends Block>(block: B, changes: Partial<B>): void {
    this.blocks.update((blocks) => blocks.map((b) => (b.id === block.id ? { ...b, ...changes } : b)));
  }

  protected editPage(block: BlockOf<'button'>, changes: Partial<OpenPageAction>): void {
    this.edit(block, { action: { ...(block.action as OpenPageAction), ...changes } });
  }

  protected retry(selectId: string): void {
    // The button goes while the list loads.
    this.host.querySelector<HTMLElement>(`#${selectId}`)?.focus();
    this.retryGuides.emit();
  }

  protected newAction(type: ButtonAction['type']): ButtonAction {
    if (type === 'open_page') return { type, url: '', newTab: false };
    if (type === 'start_flow') return { type, flowId: '' };
    return { type };
  }

  protected async replacePicture(block: BlockOf<'image'>): Promise<void> {
    const message = this.message();
    const isGone = () => this.destroyRef.destroyed || this.message() !== message;
    this.failedPicture.set(null);
    try {
      const picture = await this.choosePicture()?.();
      if (!picture) return;
      if (isGone()) this.toasts.show('The picture was not added, because the content changed meanwhile.');
      else this.edit(block, { url: picture.url, alt: picture.alt });
    } catch {
      if (!isGone()) this.failedPicture.set(block.id);
    }
  }

  protected move(block: Block, by: -1 | 1, event: MouseEvent): void {
    const to = this.blocks().findIndex((b) => b.id === block.id) + by;
    this.blocks.update((blocks) => insertAt(blocks.filter((b) => b.id !== block.id), to, block));
    // Moving the element takes the focus away. At the end of the list the other arrow is the one that still works.
    const isAtEnd = by < 0 ? to === 0 : to === this.blocks().length - 1;
    const arrow = by < 0 !== isAtEnd ? 'up' : 'down';
    afterNextRender(
      () => {
        const button = this.host.querySelector<HTMLElement>(`#block-${block.id}-${arrow} button`)!;
        button.focus();
        // When the neighbour is what moved in the page, the button kept the focus and `focus()` scrolls nothing.
        if (event.detail === 0) button.scrollIntoView({ block: 'nearest' });
      },
      { injector: this.injector },
    );
    void this.announcer.announce(`${KINDS[block.type].label} block moved to position ${to + 1} of ${this.blocks().length}`);
  }

  protected remove(block: Block): void {
    const index = this.blocks().findIndex((b) => b.id === block.id);
    this.blocks.update((blocks) => blocks.filter((b) => b.id !== block.id));
    this.focus('p-button[aria-haspopup] button');
    const toast = this.toasts.show('Block removed', () => {
      this.blocks.update((blocks) => insertAt(blocks, index, block));
      this.focus(`#block-${block.id}`);
    });
    this.removed = { id: block.id, toast };
  }

  private withdrawUndo(): void {
    if (this.removed) this.toasts.withdraw(this.removed.toast);
  }

  private add(type: BlockType): void {
    const block = this.newBlock(type, newId());
    this.blocks.update((blocks) => [...blocks, block]);
    this.openId.set(block.id);
    this.focus(`#block-${block.id}-fields :is(input, textarea)`, `#block-${block.id}`);
    if (block.type === 'image') void this.replacePicture(block);
  }

  private newBlock(type: BlockType, id: string): Block {
    switch (type) {
      case 'heading':
      case 'text':
        return { type, id, text: '' };
      case 'image':
        return { type, id, url: '', alt: '' };
      case 'video':
        return { type, id, url: '' };
      case 'button':
        return { type, id, label: '', style: 'primary', action: { type: this.tour() ? 'next' : 'done' } };
      case 'divider':
        return { type, id };
    }
  }

  /** The first of these that is there, once the change is on the page. */
  private focus(...selectors: string[]): void {
    const focus = () => selectors.map((s) => this.host.querySelector<HTMLElement>(s)).find(Boolean)?.focus();
    afterNextRender(focus, { injector: this.injector });
  }
}
