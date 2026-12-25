import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LabelChip } from '../../updates/label-chip/label-chip';
import { dayOf } from '../day';
import { PageHead } from '../page-head';
import { PublicPage } from '../public-page/public-page';

/** A page can have a thousand updates. */
const AT_ONCE = 20;

/** All updates of the public page, newest first. */
@Component({
  selector: 'app-update-feed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LabelChip, RouterLink],
  templateUrl: './update-feed.html',
  host: { class: 'block' },
})
export class UpdateFeed {
  private readonly parent = inject(PublicPage);
  protected readonly page = computed(() => this.parent.page()!);
  protected readonly words = this.parent.words;
  protected readonly dayOf = dayOf;
  private readonly shown = signal(AT_ONCE);
  protected readonly updates = computed(() => this.page().updates.slice(0, this.shown()));
  protected readonly hasMore = computed(() => this.page().updates.length > this.shown());

  constructor() {
    const head = inject(PageHead);
    effect(() => {
      const { title, updates } = this.page();
      head.set({ title, description: updates.slice(0, 3).map((update) => update.title).join(' · '), canonical: this.parent.url(), feed: this.parent.feed() });
    });
  }

  protected more(): void {
    this.shown.update((shown) => shown + AT_ONCE);
  }
}
