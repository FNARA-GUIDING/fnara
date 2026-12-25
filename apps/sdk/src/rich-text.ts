import { isSafe } from './blocks.js';
import { el } from './dom.js';

/** What `RichTextBlock` can hold. */
const TAGS = new Set(['h2', 'h3', 'h4', 'p', 'br', 'hr', 'ul', 'ol', 'li', 'blockquote', 'pre', 'strong', 'em', 'u', 's', 'code', 'a', 'img', 'aside']);
const EMPTY = new Set(['br', 'hr', 'img']);
const TONES = ['info', 'tip', 'warning'];
/** A tag with its attributes, or text. */
const PARTS = /<(\/?)([a-z][a-z0-9]*)((?:\s[^<>"]*(?:"[^"]*"[^<>"]*)*)?)>|[^<]+|</gi;
const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', amp: '&' };

const decode = (text: string) => text.replace(/&(lt|gt|quot|amp);/g, (_, name: string) => ENTITIES[name]!);
const attribute = (text: string, name: string) => decode(new RegExp(`\\s${name}="([^"]*)"`).exec(text)?.[1] ?? '');

/**
 * Builds the markup of an article. The API already cleaned it. This still makes only what is on the list, and never
 * uses `innerHTML`, which a site that demands trusted types would block. `newTab` is what a screen reader hears after a link to another site.
 */
export function renderHtml(html: string, newTab: string): HTMLElement {
  const top = el('div', 'text');
  const open: HTMLElement[] = [top];
  for (const [part, slash, name, attributes] of html.matchAll(PARTS)) {
    const parent = open[open.length - 1]!;
    if (!name) {
      parent.append(decode(part));
      continue;
    }
    const tag = name.toLowerCase();
    if (!TAGS.has(tag)) continue;
    if (slash) {
      const at = open.map(({ localName }) => localName).lastIndexOf(tag);
      if (at > 0) {
        if (tag === 'a' && (open[at] as HTMLAnchorElement).target) open[at]!.append(el('span', 'status', ` (${newTab})`));
        open.length = at;
      }
      continue;
    }
    const element = document.createElement(tag);
    if (element instanceof HTMLAnchorElement) {
      const url = attribute(attributes!, 'href');
      if (isSafe(url)) element.href = url;
      if (/^https?:/.test(element.protocol) && element.origin !== location.origin) Object.assign(element, { target: '_blank', rel: 'noopener' });
    } else if (element instanceof HTMLImageElement) {
      const url = attribute(attributes!, 'src');
      element.alt = attribute(attributes!, 'alt');
      if (/^https?:/i.test(url)) element.src = url;
    } else if (tag === 'aside') {
      const tone = attribute(attributes!, 'data-tone');
      element.className = `callout ${TONES.includes(tone) ? tone : 'info'}`;
      // A callout in an article is no landmark of the page.
      element.setAttribute('role', 'note');
    }
    parent.append(element);
    if (!EMPTY.has(tag)) open.push(element);
  }
  return top;
}
