/**
 * The live preview of the dashboard: one step of a tour, drawn like on a site. A box stands in for the element.
 * It is in a file of its own (`fnara-preview.js`), which no visitor loads. It takes no focus, sends nothing and keeps
 * nothing. Buttons and links do nothing, the keyboard passes them by, and they are read out as unavailable. What is edited may be unfinished.
 */
import type { Block, PreviewInput, TourStep } from '@fnara/contracts';
import { addStyles, ensureShadowRoot, OVERLAY_ROOT_ID, type Rect } from '@fnara/ui-primitives';
import { renderBlocks } from './blocks.js';
import { el } from './dom.js';
import { moveTo, rectOf, viewRect } from './geometry.js';
import { createLayer, mountLayer, removeLayer } from './layer.js';
import { createReader, type Reader } from './language.js';
import { drawCard, drawSpot, heightOf, measureAgain, placeCard } from './tour-card.js';

/** `.view` is as large as the window, so a change of that size is noticed. */
const CSS = `
.view{position:fixed;inset:0;visibility:hidden;pointer-events:none}
.body{overscroll-behavior:auto}
.stand-in{position:fixed;border-radius:8px;background:#d9d7e1;box-shadow:inset 0 0 0 1px #a9a6b8}
.placeholder{display:grid;place-items:center;aspect-ratio:16/9;padding:8px;text-align:center;overflow-wrap:anywhere;background:rgba(127,127,127,.2);border-radius:calc(var(--fnara-radius)*.6)}
`;

/** Of the box that stands in for the element. */
const STAND_IN = { width: 140, height: 40, least: 24 };
/** Between that box and the edge of the window. */
const INSET = 24;
/** More than a card keeps free next to an element. */
const BESIDE = 32;
/** What `center` of the primitives keeps free above and below a card. */
const CARD_MARGIN = 12;
/** Around the box, for the bright part around it. */
const CLEAR = 8;
/** The box is no further above a card in the center than this, so that the two stay one picture on a high page. */
const APART = 40;

const nothing = () => {};

/** The same rule as for a picture that is published (`httpUrlSchema` of the contracts): http(s), and no user name. */
function isPicture(url: string): boolean {
  if (url.length > 2000 || !/^https?:\/\/[^\s\\/?#@]+(?:[/?#][^\s\\]*)?$/i.test(url)) return false;
  try {
    return !!new URL(url);
  } catch {
    return false;
  }
}

/** The same rule as for a video that is published (`youtubeUrlSchema` of the contracts). The player is less strict. */
const VIDEO = '(?!videoseries|live_stream)[\\w-]{11}';
const YOUTUBE = new RegExp(
  '^https://(?:' +
    `(?:www\\.|m\\.)?youtube\\.com/watch\\?(?:[^#\\s]*&)?v=${VIDEO}(?:[&#]\\S*)?` +
    `|(?:(?:www\\.|m\\.)?youtube\\.com/(?:embed|shorts|live)|(?:www\\.)?youtube-nocookie\\.com/embed|youtu\\.be)/${VIDEO}/?(?:[?#]\\S*)?` +
    ')$',
);

/** An address that is halfway typed, or not there yet. Loading it would ask some server for nothing. */
function isUnfinished(block: Block): boolean {
  if (block.type === 'video') return block.url.length > 500 || !YOUTUBE.test(block.url);
  return block.type === 'image' && !isPicture(block.url);
}

/**
 * `shownPictures` are those in the card now. One with the same address stays, whatever its description and language:
 * a new element would ask for the address again, also before it is on the page, and one that did not load would
 * flicker. It gets what is written on a new one, and `same` says which new one it takes the place of. Pictures with
 * the same address are taken in their order.
 */
function drawParts(step: TourStep, path: string, reader: Reader, shownPictures: Element[], same: Map<Element, Element>): HTMLElement[] {
  const parts: HTMLElement[] = [];
  let run: Block[] = [];
  const draw = () => {
    parts.push(...renderBlocks(run, path, reader, nothing));
    run = [];
  };
  for (const block of step.blocks) {
    if (isUnfinished(block)) {
      draw();
      parts.push(el('div', 'placeholder', block.type === 'video' ? reader.words.video : (block as { alt: string }).alt));
    } else if (block.type === 'image') {
      draw();
      const at = shownPictures.findIndex((picture) => picture.getAttribute('src') === block.url);
      // Without the address, the new one asks for nothing.
      const [picture] = renderBlocks([at < 0 ? block : { ...block, url: '' }], path, reader, nothing);
      if (at >= 0) {
        const kept = shownPictures.splice(at, 1)[0]!;
        for (const name of ['alt', 'lang', 'dir']) {
          const value = picture!.getAttribute(name);
          if (value === null) kept.removeAttribute(name);
          else kept.setAttribute(name, value);
        }
        same.set(picture!, kept);
      }
      parts.push(picture!);
    } else run.push(block);
  }
  draw();
  // A video can be clicked in the preview no more than the rest. `inert`, so the card can still be scrolled.
  for (const part of parts) if (part.tagName === 'IFRAME') part.setAttribute('inert', '');
  return parts;
}

/**
 * Makes the children of `parent` like `next`, and keeps what did not change. A video with the same address is never
 * moved or replaced: a browser would load it again.
 */
function update(parent: Element, next: Element[]): void {
  const old = [...parent.children];
  const videos = old.filter((node) => node.tagName === 'IFRAME');
  const kept = next.map((node) => {
    if (node.tagName !== 'IFRAME') {
      const same = old.findIndex((other) => other.tagName !== 'IFRAME' && other.isEqualNode(node));
      return same < 0 ? node : old.splice(same, 1)[0]!;
    }
    // Only one that comes after those already kept, so their order can stay.
    const at = videos.findIndex((other) => other.getAttribute('src') === node.getAttribute('src'));
    if (at < 0) return node;
    const video = videos.splice(0, at + 1).pop()!;
    // The title is in the language of the reader.
    video.setAttribute('title', node.getAttribute('title')!);
    return video;
  });
  for (const node of [...parent.children]) if (!kept.includes(node)) node.remove();
  // From the end, each before the one that follows it. A video that stays is already in its place.
  let after: Element | null = null;
  for (const node of kept.reverse()) {
    if (node.parentNode !== parent || (node.tagName !== 'IFRAME' && node.nextElementSibling !== after)) parent.insertBefore(node, after);
    after = node;
  }
}

/**
 * For an element with its card in the center. On a site the card may cover it; here the box stays in sight, above the
 * card, or beside it when there is more room there.
 */
function clearOfCard(view: Rect, card: HTMLElement, body: HTMLElement): Rect {
  // As high as `center` will make it.
  const above = (view.height - Math.min(heightOf(card, body), view.height - 2 * CARD_MARGIN)) / 2;
  const beside = (view.width - card.offsetWidth) / 2;
  const isAbove = above >= STAND_IN.least + 2 * CLEAR || above >= beside;
  const fit = (room: number, size: number) => Math.max(CLEAR, Math.min(size, room - 2 * CLEAR));
  const width = isAbove ? STAND_IN.width : fit(beside, STAND_IN.width);
  const height = isAbove ? fit(above, STAND_IN.height) : STAND_IN.height;
  return {
    left: view.left + ((isAbove ? view.width : beside) - width) / 2,
    top: view.top + (isAbove ? above - height - Math.min(APART, (above - height) / 2) : (view.height - height) / 2),
    width,
    height,
  };
}

/** Where the element would be, with room for the card on the side the step asks for. */
function standInRect(placement: TourStep['placement'], card: HTMLElement, body: HTMLElement): Rect {
  const view = viewRect();
  if (placement === 'center') return clearOfCard(view, card, body);
  const isBeside = placement === 'left' || placement === 'right';
  const room = view.width - card.offsetWidth - BESIDE - INSET;
  const width = Math.max(STAND_IN.least, Math.min(STAND_IN.width, isBeside ? room : view.width - 2 * INSET));
  const { height } = STAND_IN;
  const middle = { left: (view.width - width) / 2, top: (view.height - height) / 2 };
  const at = {
    // Below comes first for `auto`, so there is more room below.
    auto: { left: middle.left, top: view.height / 5 },
    top: { left: middle.left, top: view.height - height - INSET },
    bottom: { left: middle.left, top: INSET },
    left: { left: view.width - width - INSET, top: middle.top },
    right: { left: INSET, top: middle.top },
  }[placement];
  return { left: view.left + at.left, top: view.top + at.top, width, height };
}

interface Shown {
  /** Flow and step. Another step gets a new card, as on a site. */
  key: string;
  layer: HTMLElement;
  card: HTMLElement;
  body: HTMLElement;
  arrow: HTMLElement;
  closer: Element;
  standIn?: HTMLElement | undefined;
  spot?: HTMLElement | undefined;
  backdrop?: HTMLElement | undefined;
  placement: TourStep['placement'];
  /** Places again when the window, a picture or a font changes the sizes. */
  sizes?: ResizeObserver | undefined;
}

let shown: Shown | undefined;
/** What came before the page had a body to draw in. */
let early: PreviewInput | undefined;

function hide(): void {
  if (!shown) return;
  shown.sizes?.disconnect();
  removeLayer(shown.layer);
  shown = undefined;
}

function place(): void {
  const { standIn, placement, card, body } = shown!;
  let rect: Rect | undefined;
  if (standIn) {
    const wanted = standInRect(placement, card, body);
    moveTo(standIn, wanted);
    standIn.style.width = `${wanted.width}px`;
    standIn.style.height = `${wanted.height}px`;
    rect = rectOf(standIn);
  }
  placeCard(shown!, rect, placement);
}

/** Adds, keeps or removes a part that is behind the card. */
function behind(current: HTMLElement | undefined, wanted: boolean, make: () => HTMLElement, before: Element): HTMLElement | undefined {
  if (!wanted) return void current?.remove();
  if (current) return current;
  const part = make();
  before.before(part);
  return part;
}

/**
 * Shows this step, or changes what is shown to match it. Call it after every change.
 * Only what changed is drawn again. A step that the flow does not have clears the preview.
 * Called before the page has a body, it draws the last input once the page is ready.
 */
export function show(input: PreviewInput): void {
  if (!document.body) {
    if (!early) document.addEventListener('DOMContentLoaded', () => early && show(early), { once: true });
    early = input;
    return;
  }
  early = undefined;
  const { flow, stepId, theme, languages, language } = input;
  const steps = flow.type === 'tour' ? flow.content.steps : [];
  const index = steps.findIndex((step) => step.id === stepId);
  const step = steps[index];
  if (!step) return hide();

  const key = `${flow.id} ${step.id}`;
  if (shown && (shown.key !== key || !shown.layer.isConnected)) hide();
  const reader = createReader({ languages }, language);
  const wanted = createLayer(theme, reader.language);
  // A step that still has no element, but a side, will have one.
  const hasElement = !!step.element || step.placement !== 'center';
  const same = new Map<Element, Element>();
  const drawn = drawCard({
    parts: drawParts(step, `flows.${flow.id}.content.steps.${step.id}.blocks`, reader, [...(shown?.body.children ?? [])].filter((part) => part.tagName === 'IMG'), same),
    size: step.size,
    hasElement,
    words: reader.words,
    index,
    total: steps.length,
    showProgress: flow.content.showProgress,
    // On a site, the person got here from the steps before.
    back: flow.content.showBack && index > 0 ? nothing : undefined,
    close: nothing,
  });
  // They do nothing, so the keyboard does not stop at them. A long card still gets the focus, to scroll.
  for (const button of drawn.card.querySelectorAll('button')) {
    button.tabIndex = -1;
    button.setAttribute('aria-disabled', 'true');
  }

  if (!shown) {
    const root = ensureShadowRoot(OVERLAY_ROOT_ID);
    mountLayer(root, wanted);
    addStyles(root, CSS);
    const view = el('div', 'view');
    wanted.append(view, drawn.card);
    drawn.card.setAttribute('open', '');
    const closer = drawn.card.querySelector('.close')!;
    const sizes = globalThis.ResizeObserver && new ResizeObserver(() => shown && place());
    shown = { key, layer: wanted, card: drawn.card, body: drawn.body, arrow: drawn.arrow, closer, placement: step.placement, sizes };
  } else {
    const { layer, card, body, closer } = shown;
    layer.lang = wanted.lang;
    layer.dir = wanted.dir;
    layer.style.cssText = wanted.style.cssText;
    for (const name of ['aria-label', 'aria-describedby']) card.setAttribute(name, drawn.card.getAttribute(name)!);
    card.style.width = drawn.card.style.width;
    closer.setAttribute('aria-label', reader.words.close);
    update(body, [...drawn.body.children].map((part) => same.get(part) ?? part));
    measureAgain(body);
    shown.placement = step.placement;
  }

  const { card, body, sizes } = shown;
  shown.standIn = behind(shown.standIn, hasElement, () => {
    const box = el('div', 'stand-in');
    box.setAttribute('aria-hidden', 'true');
    return box;
  }, card);
  shown.spot = behind(shown.spot, hasElement, () => drawSpot(step.dim), card);
  if (shown.spot) shown.spot.className = drawSpot(step.dim).className;
  // On a site the card is a modal dialog here, and the browser dims the page.
  shown.backdrop = behind(shown.backdrop, !hasElement && step.dim, () => el('div', 'dim'), card);

  place();
  sizes?.disconnect();
  for (const part of [shown.layer.querySelector('.view')!, ...body.children]) sizes?.observe(part);
}
