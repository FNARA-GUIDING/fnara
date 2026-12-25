/**
 * How a step looks. The player and the preview draw with this, so the preview cannot differ from the site.
 * Nothing here takes the focus, waits or listens: that is the player's work.
 */
import type { TourStep } from '@fnara/contracts';
import { center, place, type Rect } from '@fnara/ui-primitives';
import { button, el } from './dom.js';
import { moveTo, viewRect } from './geometry.js';
import type { Reader } from './language.js';

/** Around the bright element. */
const PADDING = 6;
const MAX_DOTS = 8;
/** Next to an element, then in the center. */
const WIDTHS = { small: [280, 380], medium: [340, 460], large: [420, 640] } as const;
/** `:is`, because a browser that does not know `:modal` would throw. */
export const MODAL = ':is(dialog:modal)';

export interface CardOptions {
  /** The blocks of the step, as `renderBlocks` made them. */
  parts: HTMLElement[];
  size: TourStep['size'];
  /** Next to an element, and not in the center without one. */
  hasElement: boolean;
  words: Reader['words'];
  /** Of the step, from 0. */
  index: number;
  total: number;
  showProgress: boolean;
  /** Left out: the card has no Back button. */
  back?: (() => void) | undefined;
  close(): void;
}

/** A card that is not on the page yet. `lines`: its headings and texts. */
export function drawCard({ parts, size, hasElement, words, index, total, showProgress, back, close }: CardOptions) {
  const stepLabel = words.step.replace('{n}', `${index + 1}`).replace('{total}', `${total}`);
  const lines = parts.filter((part) => /^(H2|P)$/.test(part.tagName));

  let foot = parts[parts.length - 1];
  const extra: HTMLElement[] = [];
  if (showProgress && total > 1) {
    const dots = el('span', 'dots', total > MAX_DOTS ? `${index + 1} / ${total}` : undefined);
    if (total <= MAX_DOTS) dots.append(...Array.from({ length: total }, (_, i) => el('i', i <= index ? 'on' : '')));
    dots.setAttribute('role', 'img');
    dots.setAttribute('aria-label', stepLabel);
    extra.push(dots);
  }
  if (back) extra.push(button('back', words.back, back));
  if (extra.length) {
    if (foot?.className !== 'row') parts.push((foot = el('div', 'row')));
    foot.prepend(...extra);
  }

  const card = el('dialog', 'card');
  card.tabIndex = -1;
  card.style.width = `${WIDTHS[size][hasElement ? 0 : 1]}px`;
  card.setAttribute('aria-label', lines[0]?.textContent ?? stepLabel);
  lines.slice(1).forEach((line, i) => (line.id = `line-${i}`));
  card.setAttribute('aria-describedby', lines.slice(1).map((line) => line.id).join(' '));
  const closer = button('close', '', close);
  closer.setAttribute('aria-label', words.close);
  const body = el('div', 'body');
  body.append(...parts);
  const arrow = el('span', 'arrow');
  card.append(arrow, closer, body);
  return { card, body, arrow, lines };
}

/** The bright part around the element. */
export const drawSpot = (dim: boolean): HTMLElement => el('div', `spot ${dim ? 'dark' : ''}`);

/** The height the text of a card needs, and the sizes it was measured at. */
const measured = new WeakMap<HTMLElement, { sizes: string; height: number }>();

/**
 * The height that the text needs. Measured only when the window's height (a picture is at most 40vh), the card or a
 * part of its text changed size, so scrolling costs nothing. The limit of the last placing is lifted for it: under that,
 * a scroll bar makes a picture or video narrower and so less high, and that lower height would become the next limit,
 * and the bar would stay.
 */
export function heightOf(card: HTMLElement, body: HTMLElement): number {
  const sizes = `${innerHeight} ${card.offsetWidth} ${Array.from(body.children, (part) => (part as HTMLElement).offsetHeight)}`;
  const last = measured.get(body);
  if (last?.sizes === sizes) return last.height;
  const { scrollTop } = body;
  const { maxHeight } = body.style;
  body.style.maxHeight = '';
  const height = body.scrollHeight;
  body.style.maxHeight = maxHeight;
  body.scrollTop = scrollTop;
  measured.set(body, { sizes, height });
  return height;
}

/** After the text of a card was changed: its parts may have the sizes they had, and need another height. */
export const measureAgain = (body: HTMLElement) => measured.delete(body);

interface Drawn {
  layer: HTMLElement;
  card: HTMLElement;
  body: HTMLElement;
  arrow: HTMLElement;
  spot?: HTMLElement | undefined;
}

/** Puts an open card next to `rect`, which is where the element is, or in the center. */
export function placeCard({ layer, card, body, arrow, spot }: Drawn, rect: Rect | undefined, placement: TourStep['placement']): void {
  const box = { width: card.offsetWidth, height: heightOf(card, body) };
  const view = viewRect();
  const placed = rect && placement !== 'center' ? place(rect, box, view, placement) : undefined;
  const at = placed ?? center(box, view);
  // Without the top layer, a page that moves or filters its body has its own origin for what is fixed.
  const origin = card.matches(MODAL) ? { left: 0, top: 0 } : layer.getBoundingClientRect();
  moveTo(card, { left: at.left - origin.left, top: at.top - origin.top });
  body.style.maxHeight = `${at.height}px`;
  // A long text scrolls, and the keyboard has to get there too. -1 and not nothing: it may have the focus.
  body.tabIndex = box.height > at.height ? 0 : -1;
  arrow.hidden = true;
  if (rect && spot) {
    moveTo(spot, { left: rect.left - PADDING - origin.left, top: rect.top - PADDING - origin.top });
    spot.style.width = `${rect.width + 2 * PADDING}px`;
    spot.style.height = `${rect.height + 2 * PADDING}px`;
  }
  if (rect && placed) pointAt(arrow, rect, placed);
}

/** The arrow, unless the card had to cover the element. */
function pointAt(arrow: HTMLElement, rect: Rect, { side, left, top, width, height }: ReturnType<typeof place>): void {
  const isBeside = side === 'left' || side === 'right';
  arrow.hidden =
    left < rect.left + rect.width && rect.left < left + width && top < rect.top + rect.height && rect.top < top + height;
  const along = (from: number, size: number, start: number, length: number) =>
    Math.max(14, Math.min(from + size / 2 - start - 7, length - 28));
  moveTo(arrow, {
    left: isBeside ? (side === 'right' ? -7 : width - 7) : along(rect.left, rect.width, left, width),
    top: isBeside ? along(rect.top, rect.height, top, height) : side === 'bottom' ? -7 : height - 7,
  });
}
