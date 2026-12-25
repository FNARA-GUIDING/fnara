import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, model } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { DoublePress } from '../../../ui/double-press';
import { Icon } from '../../../ui/icon/icon';
import { GuideLink } from '../../guide-link/guide-link';
import { OtherGuides } from '../../other-guides';
import { PageField } from '../../page-field/page-field';
import { type GuideItem, type LinkItem, MAX_SECTION_ITEMS, newGuideItem, newLinkItem } from '../sections';

type Item = GuideItem | LinkItem;

/** The guides or links of one section, in the order people see them. */
@Component({
  selector: 'app-section-items',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, GuideLink, Icon, InputTextModule, PageField],
  templateUrl: './section-items.html',
  host: { class: 'grid gap-3' },
})
export class SectionItems {
  readonly items = model.required<Item[]>();
  readonly of = input.required<'guide' | 'link'>();

  private readonly others = inject(OtherGuides);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly removing = new DoublePress();
  private readonly moving = new DoublePress();
  protected readonly max = MAX_SECTION_ITEMS;
  protected readonly noun = computed(() => (this.of() === 'guide' ? 'Guide' : 'Link'));
  protected readonly entries = computed(() => this.items().map((item) => ({ item, flowId: 'flowId' in item ? item.flowId : undefined, link: 'url' in item ? item : undefined })));

  protected edit(id: string, change: Partial<GuideItem & LinkItem>): void {
    this.items.update((items) => items.map((item) => (item.id === id ? ({ ...item, ...change } as Item) : item)));
  }

  /** What may be left out is not saved while it is empty. */
  protected explain(id: string, text: string): void {
    this.items.update((items) =>
      items.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item, text };
        if (!text.trim()) delete (next as Item).text;
        return next;
      }),
    );
  }

  /** Without a title of its own, it gets the name of the guide, also when another one is chosen after that. */
  protected link(item: Item, flowId: string): void {
    const titleOf = (guide: string | undefined) => this.others.all().find(({ id }) => id === guide)?.name.slice(0, 120).replace(/\p{Surrogate}$/u, '');
    const title = titleOf(flowId);
    const isOwn = item.title.trim() && item.title !== titleOf('flowId' in item ? item.flowId : undefined);
    this.edit(item.id, { flowId, ...(!isOwn && title && { title }) });
  }

  protected add(): void {
    const item = this.of() === 'guide' ? newGuideItem() : newLinkItem();
    this.items.update((items) => [...items, item]);
    this.focus(`[data-item="${item.id}"] :is(select, input)`);
  }

  protected remove(index: number, event: MouseEvent): void {
    if (this.removing.isSecond(event)) return;
    this.items.update((items) => items.filter((_, i) => i !== index));
    const next = this.items()[Math.min(index, this.items().length - 1)];
    this.focus(next ? `[data-item="${next.id}"] :is(select, input)` : '[data-add] button');
  }

  protected moveUp(index: number, event: MouseEvent): void {
    if (this.moving.isSecond(event)) return;
    const item = this.items()[index]!;
    this.items.update((items) => [...items.slice(0, index - 1), item, items[index - 1]!, ...items.slice(index + 1)]);
    // At the top there is no way further up.
    this.focus(index === 1 ? `[data-item="${item.id}"] :is(select, input)` : `[data-item="${item.id}"] [data-up] button`);
    void this.announcer.announce(`${this.noun()} moved to position ${index} of ${this.items().length}`);
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }
}
