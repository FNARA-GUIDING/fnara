import type { Block, ButtonAction, OpenPageAction } from '@fnara/contracts';
import { button, el } from './dom.js';
import type { Reader } from './language.js';

const VIDEO_ID = /(?:[?&]v=|\/(?:embed|shorts|live)\/|youtu\.be\/)([\w-]{11})/;
/** Seconds, or a time such as `1h2m3s`. */
const VIDEO_START = /[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)?/;

const opensApp = (url: string) => /^(mailto|tel):/i.test(url);

/** Opens in this tab: not a new tab, an email or a phone call. */
export const opensHere = ({ url, newTab }: OpenPageAction): boolean => !newTab && !opensApp(url);

/** The publisher checks this too. Never run a script that came with a guide. */
export const isSafe = (url: string) => /^(https?:|mailto:|tel:|\/)/i.test(url);

export function openPage({ url, newTab }: OpenPageAction): void {
  if (!isSafe(url)) return;
  if (newTab && !opensApp(url)) open(url, '_blank', 'noopener');
  else location.assign(url);
}

function video(url: string, title: string): HTMLElement {
  const frame = el('iframe', 'video');
  const [, hours = 0, minutes = 0, seconds = 0] = VIDEO_START.exec(url) ?? [];
  const start = +hours * 3600 + +minutes * 60 + +seconds;
  frame.title = title;
  frame.allow = 'encrypted-media; fullscreen; picture-in-picture';
  // YouTube plays nothing when it cannot see which site asks, and the site may hide that by default.
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.src = `https://www.youtube-nocookie.com/embed/${VIDEO_ID.exec(url)?.[1]}?rel=0${start ? `&start=${start}` : ''}`;
  return frame;
}

/** `path` leads to the blocks from the top of the release, for the translations. Buttons that follow each other share a `.row`. */
export function renderBlocks(blocks: Block[], path: string, { translate, main, words }: Reader, act: (action: ButtonAction) => void): HTMLElement[] {
  const parts: HTMLElement[] = [];
  let row: HTMLElement | undefined;
  for (const block of blocks) {
    const write = (element: HTMLElement, field: string, text: string) => {
      const translated = translate(`${path}.${block.id}.${field}`);
      // Read in its own language: a line without a translation may run the other way.
      if (translated === null) Object.assign(element, { lang: main.code, dir: main.direction });
      return translated ?? text;
    };
    if (block.type === 'button') {
      const { action } = block;
      const element = button(`button ${block.style}`, '', () => act(action));
      element.textContent = write(element, 'label', block.label);
      if (!row) parts.push((row = el('div', 'row')));
      row.append(element);
      continue;
    }
    row = undefined;
    if (block.type === 'heading' || block.type === 'text') {
      const element = el(block.type === 'heading' ? 'h2' : 'p');
      element.textContent = write(element, 'text', block.text);
      parts.push(element);
    } else if (block.type === 'image') {
      const element = el('img');
      element.alt = block.alt && write(element, 'alt', block.alt);
      // It shows its description then, which may not run under the close button.
      element.onerror = () => (element.className = 'broken');
      element.src = block.url;
      parts.push(element);
    } else {
      parts.push(block.type === 'video' ? video(block.url, words.video) : el('hr'));
    }
  }
  return parts;
}
