import { DOCUMENT, DestroyRef, Injectable, inject } from '@angular/core';

export interface HeadInfo {
  title: string;
  description?: string | undefined;
  image?: string | undefined;
  /** The one address of this page. Without it, search engines are asked to leave the page out. */
  canonical?: string | undefined;
  feed?: string | undefined;
}

/** What search engines, feed readers and previews of a link read. Goes away with the page. */
@Injectable()
export class PageHead {
  private readonly document = inject(DOCUMENT);
  private added: Element[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clear());
  }

  set({ title, description, image, canonical, feed }: HeadInfo): void {
    this.clear();
    this.document.title = title;
    this.add('meta', { property: 'og:title', content: title });
    if (description) {
      this.add('meta', { name: 'description', content: description });
      this.add('meta', { property: 'og:description', content: description });
    }
    if (image) this.add('meta', { property: 'og:image', content: image });
    if (canonical) this.add('link', { rel: 'canonical', href: canonical });
    else this.add('meta', { name: 'robots', content: 'noindex' });
    if (feed) this.add('link', { rel: 'alternate', type: 'application/rss+xml', title, href: feed });
  }

  private add(name: 'link' | 'meta', attributes: Record<string, string>): void {
    const element = this.document.createElement(name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    this.document.head.append(element);
    this.added.push(element);
  }

  private clear(): void {
    this.added.forEach((element) => element.remove());
    this.added = [];
  }
}
