import { ChangeDetectionStrategy, Component, computed, effect, inject, linkedSignal, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { PageReaction, ProductUpdate, UpdateReaction } from '@fnara/contracts';
import { textOn } from '../../../theme/guide-colors';
import { PublicApi } from '../../core/api/api';
import { LabelChip } from '../../updates/label-chip/label-chip';
import { dayOf } from '../day';
import { PageHead } from '../page-head';
import { PublicPage } from '../public-page/public-page';
import { keepReaction, reactionTo, visitorId } from '../visitor';
import { videoAddress } from './video-address';

const FACES: { reaction: UpdateReaction; face: string }[] = [
  { reaction: 'love', face: '😍' },
  { reaction: 'neutral', face: '😐' },
  { reaction: 'sad', face: '🙁' },
];

/** One update on the public page. */
@Component({
  selector: 'app-update-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LabelChip, RouterLink],
  templateUrl: './update-view.html',
  host: { class: 'block' },
})
export class UpdateView {
  private readonly api = inject(PublicApi);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly parent = inject(PublicPage);
  protected readonly page = computed(() => this.parent.page()!);
  protected readonly words = this.parent.words;
  protected readonly dayOf = dayOf;
  protected readonly faces = FACES;
  protected readonly buttonText = computed(() => textOn(this.page().theme.accentColor));

  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  private readonly id = computed(() => this.params().get('updateId')!.toLowerCase());
  /** From the list, which is there already: everything but the content. */
  protected readonly update = computed(() => this.page().updates.find(({ id }) => id === this.id()));
  protected readonly full = resource({
    params: () => (this.update() ? { path: `${this.parent.path()}/updates/${this.id()}`, language: this.page().language.code } : undefined),
    loader: ({ params: { path, language }, abortSignal }) => this.api.get<ProductUpdate>(`${path}?language=${language}`, abortSignal),
  });
  protected readonly blocks = computed(() =>
    (this.full.hasValue() ? this.full.value().blocks : []).map((block) => {
      const address = block.type === 'video' ? videoAddress(block.url) : null;
      // Safe: made here, always on youtube-nocookie.com, with an id of letters, digits, dashes and underscores.
      return { block, video: address && this.sanitizer.bypassSecurityTrustResourceUrl(address) };
    }),
  );

  protected readonly reaction = linkedSignal(() => reactionTo(this.id()));
  protected readonly said = signal('');
  /** Only the last press counts. */
  private presses = 0;

  constructor() {
    const head = inject(PageHead);
    effect(() => {
      const update = this.update();
      const { title } = this.page();
      if (!update) return head.set({ title: this.words().goneUpdate });
      head.set({
        title: `${update.title} · ${title}`,
        description: update.summary,
        image: update.cover?.url,
        canonical: `${this.parent.url()}/${update.id}`,
        feed: this.parent.feed(),
      });
    });
  }

  /** Pressed again, a reaction is taken back. It shows at once, and goes back when it did not arrive. */
  protected async react(pressed: UpdateReaction): Promise<void> {
    const id = this.id();
    const press = ++this.presses;
    const reaction = this.reaction() === pressed ? null : pressed;
    this.reaction.set(reaction);
    this.said.set(reaction ? this.words().thanks : '');
    try {
      await this.api.post(`${this.parent.path()}/updates/${id}/reaction`, { visitorId: visitorId(), reaction } satisfies PageReaction);
      keepReaction(id, reaction);
    } catch {
      if (press !== this.presses || id !== this.id()) return;
      this.reaction.set(reactionTo(id));
      this.said.set(this.words().notSaved);
    }
  }

  protected retry(): void {
    this.full.reload();
  }
}
