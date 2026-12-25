import type { ButtonAction, Hotspot, HotspotFlow } from '@fnara/contracts';
import { addStyles, place, type Rect } from '@fnara/ui-primitives';
import { openPage, renderBlocks } from './blocks.js';
import { button, el } from './dom.js';
import { isVisible } from './finder.js';
import { focused, moveTo, rectOf, scaleOf, viewRect, zoomOf } from './geometry.js';
import { createReader } from './language.js';
import { createLayer, mountLayer, removeLayer } from './layer.js';
import type { Player } from './players.js';

/** The part of a beacon that takes clicks and touches. */
const SIZE = 28;
/** Between the element and the beacon. */
const GAP = 2;
const TIP_WIDTH = 300;
/** Elements are looked for at most this often, and less often when a look takes long. */
const LOOK_EVERY_MS = 200;
/** What happens in an iframe or a shadow root is not seen, so there is a look from time to time as well. */
const LOOK_ANYWAY_MS = 2000;
/** After this long on a page, an element counts as missing. */
const PATIENCE_MS = 15_000;
/** Time to move the mouse from the beacon to its tip. */
const LEAVE_MS = 250;
/** Drawn by the browser above all of the page, so also above the beacons. */
const TOP_LAYER = ':is(dialog:modal,[popover])';

const CSS = `
.beacon{position:fixed;inset:0 auto auto 0;display:grid;place-items:center;width:${SIZE}px;height:${SIZE}px;padding:0;border-radius:50%;will-change:transform}
.beacon[hidden]{display:none}
.beacon.off{opacity:0;pointer-events:none}
.beacon::before{content:"";grid-area:1/1;width:14px;height:14px;border-radius:50%;background:var(--fnara-color-accent);box-shadow:0 0 0 2px var(--fnara-color-bg),0 0 0 3px rgba(30,20,70,.3)}
.beacon.icon::before{content:"?";width:20px;height:20px;font-size:14px;line-height:20px;font-weight:700;text-align:center;color:var(--on-accent)}
.beacon:focus-visible{outline:3px solid var(--fnara-color-fg);outline-offset:0;box-shadow:0 0 0 6px var(--fnara-color-bg)}
.tip{z-index:1}
/* A line without a translation can run against the layer, and the close button is at the end of the layer. */
[dir=rtl] .tip :is(h2,p)[dir=ltr]:first-child{padding:0 0 0 28px}
[dir=ltr] .tip :is(h2,p)[dir=rtl]:first-child{padding:0 28px 0 0}
@media (prefers-reduced-motion:no-preference){.beacon.dot::after{content:"";grid-area:1/1;width:14px;height:14px;border-radius:50%;background:var(--fnara-color-accent);animation:pulse 1.8s ease-out infinite}@keyframes pulse{from{opacity:.6}70%,to{opacity:0;transform:scale(2.4)}}}
`;

interface Beacon {
  spot: Hotspot;
  button: HTMLButtonElement;
  element?: Element | undefined;
  /** The CSS zoom around the element. Takes long to find out in some browsers, so not in every frame. */
  scale: number;
  /** Scrolled out of its box. Its beacon can still get the focus, which scrolls it back. */
  isClipped: boolean;
  isCovered: boolean;
  wasFound: boolean;
  /** What is on the page now, to write only what changes. */
  at: string;
  /** In this frame. Undefined: the element is not there. */
  rect?: Rect | undefined;
}

/** Only one tip is open, whichever guide it belongs to. */
let closeOpenTip: (() => void) | undefined;

const center = (side: Hotspot['side'], { left, top, width, height }: Rect) => ({
  left: side === 'left' ? left - GAP - SIZE / 2 : side === 'right' ? left + width + GAP + SIZE / 2 : left + width / 2,
  top: side === 'top' ? top - GAP - SIZE / 2 : side === 'bottom' ? top + height + GAP + SIZE / 2 : top + height / 2,
});

/** Where a beacon waits while its element is out of the window. It is not moved there, so it costs nothing. */
const PARKED = 'translate(-999px,-999px)';

const overlaps = (a: Rect, b: Rect) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/** The smallest box around both. */
function around(a: Rect, b: Rect): Rect {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return { left, top, width: Math.max(a.left + a.width, b.left + b.width) - left, height: Math.max(a.top + a.height, b.top + b.height) - top };
}

/** Something that stays in place while the page scrolls is over the element: a header, or a dialog of the site. */
function coverOf(element: Element, { left, top, width, height }: Rect, host: Element): Element | undefined {
  if (element.ownerDocument !== document || !document.elementsFromPoint) return undefined;
  // The page sees the outermost shadow host, not what is in it.
  let outer = element;
  for (let root = outer.getRootNode(); root instanceof ShadowRoot; root = outer.getRootNode()) outer = root.host;
  const hit = document.elementsFromPoint(left + width / 2, top + height / 2).find((other) => other !== host);
  for (let at = hit ?? null; at && !at.contains(outer) && !outer.contains(at); at = at.parentElement) {
    if (/^(fixed|sticky)$/.test(getComputedStyle(at).position)) return at;
  }
  return undefined;
}

export const playHotspots: Player<HotspotFlow> = (flow, context) => {
  const { hotspots } = flow.content;
  const reader = createReader(context.release);
  /** Ids. All of them opened, but the guide is here again: it starts over. */
  let opened = context.opened.filter((id) => hotspots.some((spot) => spot.id === id));
  if (opened.length === hotspots.length) opened = [];

  const layer = createLayer(context.release.theme, reader.language);
  const life = new AbortController();
  const { signal } = life;
  const startedAt = Date.now();
  let beacons: Beacon[] = [];
  let open: { beacon: Beacon; card: HTMLElement; body: HTMLElement; arrow: HTMLElement } | undefined;
  let shown = false;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;
  let lastLook = 0;
  let lookMs = 0;
  /** The focus goes back to a beacon. That must not open its tip again. */
  let isQuiet = false;

  const root = () => layer.getRootNode() as ShadowRoot;

  function mount(): void {
    const into = context.root();
    addStyles(into, CSS);
    mountLayer(into, layer);
  }

  function remove(): void {
    life.abort();
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    clearTimeout(leaveTimer);
    watcher?.disconnect();
    clipping?.disconnect();
    if (closeOpenTip === close) closeOpenTip = undefined;
    removeLayer(layer);
  }

  function end(type?: 'guide_completed' | 'guide_dismissed'): void {
    if (signal.aborted) return;
    remove();
    if (type) context.emit({ type });
    if (type === 'guide_completed') context.saveOpened([]);
    context.ended();
  }

  /** An error in here must not leave anything on the page. */
  const safe =
    <A extends unknown[]>(action: (...args: A) => void) =>
    (...args: A) => {
      if (signal.aborted) return;
      try {
        action(...args);
      } catch {
        end();
      }
    };

  let isCompleted = false;
  const complete = () => {
    if (isCompleted) return;
    isCompleted = true;
    context.emit({ type: 'guide_completed' });
    // When it comes again, it starts over.
    context.saveOpened([]);
  };

  function act(action: ButtonAction): void {
    if (action.type === 'open_page') return openPage(action);
    if (action.type === 'next') return;
    if (action.type === 'done') return end(isCompleted ? undefined : 'guide_completed');
    end(isCompleted ? undefined : 'guide_dismissed');
    if (action.type === 'start_flow') context.startFlow(action.flowId);
  }

  const close = safe(() => {
    if (!open) return;
    clearTimeout(leaveTimer);
    const { beacon, card } = open;
    const hadFocus = isInside(root().activeElement);
    open = undefined;
    if (closeOpenTip === close) closeOpenTip = undefined;
    beacon.button.setAttribute('aria-expanded', 'false');
    const stays = beacon.spot.keepAfterOpen;
    if (hadFocus) {
      isQuiet = true;
      if (stays) beacon.button.focus({ preventScroll: true });
      else (beacon.element as HTMLElement | undefined)?.focus?.({ preventScroll: true });
      isQuiet = false;
    }
    card.remove();
    if (stays) return;
    drop(beacon);
    if (!beacons.length) end();
  });

  function drop(beacon: Beacon): void {
    beacon.button.remove();
    if (beacon.element) clipping?.unobserve(beacon.element);
    beacons = beacons.filter((other) => other !== beacon);
  }

  const isInside = (node: Element | null) => !!open && !!node && (open.beacon.button === node || open.card.contains(node));

  function show(beacon: Beacon): void {
    clearTimeout(leaveTimer);
    if (open?.beacon === beacon) return;
    closeOpenTip?.();
    // That was the last thing to do for the guide.
    if (signal.aborted) return;
    closeOpenTip = close;
    const { spot } = beacon;
    const parts = renderBlocks(spot.blocks, `flows.${flow.id}.content.hotspots.${spot.id}.blocks`, reader, safe(act));
    const card = el('dialog', 'card tip');
    card.setAttribute('open', '');
    card.tabIndex = -1;
    card.id = `tip-${spot.id}`;
    card.style.width = `${TIP_WIDTH}px`;
    card.setAttribute('aria-label', beacon.button.getAttribute('aria-label')!);
    const cross = button('close', '', close);
    cross.setAttribute('aria-label', reader.words.close);
    const body = el('div', 'body');
    body.id = `body-${spot.id}`;
    body.append(...parts);
    const arrow = el('span', 'arrow');
    card.append(arrow, cross, body);
    card.addEventListener('pointerenter', () => clearTimeout(leaveTimer));
    card.addEventListener('pointerleave', leave);
    card.addEventListener('focusout', left);
    // The browser closes a dialog by itself, for example with the back button of a phone.
    card.addEventListener('close', close);
    // After the beacon, so that the Tab key goes from one to the other.
    beacon.button.after(card);
    beacon.button.setAttribute('aria-expanded', 'true');
    beacon.button.setAttribute('aria-describedby', body.id);
    open = { beacon, card, body, arrow };
    draw();
    if (opened.includes(spot.id)) return;
    // With what other tabs opened: together they may have opened all.
    opened = [...new Set([...opened, ...context.opened, spot.id])];
    context.emit({ type: 'hotspot_opened', hotspotId: spot.id });
    context.saveOpened(opened);
    if (hotspots.every(({ id }) => opened.includes(id))) complete();
  }

  /** The mouse went away. Whoever clicked, or uses the keyboard, is still reading. */
  const leave = safe((event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || open?.beacon.spot.openOn !== 'hover') return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(safe(() => {
      if (!isInside(root().activeElement)) close();
    }), LEAVE_MS);
  });

  /** Asked afterwards, when the focus is where it goes. Not when the person went to another window or into a video. */
  const left = safe(() => {
    setTimeout(safe(() => {
      if (open && document.hasFocus() && !isInside(root().activeElement) && focused() && !open.card.matches(':hover')) close();
    }));
  });

  function makeBeacon(spot: Hotspot): Beacon {
    const heading = spot.blocks.find(({ type }) => type === 'heading');
    const [title] = heading ? renderBlocks([heading], `flows.${flow.id}.content.hotspots.${spot.id}.blocks`, reader, () => {}) : [];
    const element = button(`beacon ${spot.style}`, '', () => {});
    element.hidden = true;
    element.setAttribute('aria-label', title?.textContent || reader.words.tip);
    element.setAttribute('aria-haspopup', 'dialog');
    element.setAttribute('aria-expanded', 'false');
    const beacon: Beacon = { spot, button: element, scale: 1, isClipped: false, isCovered: false, wasFound: false, at: '' };
    element.onclick = safe((event: MouseEvent) => {
      const isKeyboard = event.detail === 0;
      if (open?.beacon === beacon && !isKeyboard && spot.openOn === 'click') return close();
      show(beacon);
      if (isKeyboard) open?.card.focus({ preventScroll: true });
    });
    element.addEventListener('pointerenter', safe((event: PointerEvent) => {
      if (event.pointerType === 'mouse' && spot.openOn === 'hover') show(beacon);
    }));
    element.addEventListener('pointerleave', leave);
    element.addEventListener('focus', safe(() => {
      // `:is`, because a browser that does not know it would throw.
      if (isQuiet || !element.matches(':is(:focus-visible)')) return;
      beacon.element?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      show(beacon);
    }));
    element.addEventListener('focusout', left);
    return beacon;
  }

  function attach(beacon: Beacon, element: Element | undefined): void {
    if (beacon.element === element) return;
    if (beacon.element) clipping?.unobserve(beacon.element);
    Object.assign(beacon, { element, isClipped: false, isCovered: false });
    if (element) clipping?.observe(element);
  }

  /** Finds the elements. The site may have made them again, or shows them only now. */
  const look = safe(() => {
    clearTimeout(timer);
    timer = undefined;
    const from = performance.now();
    lastLook = Date.now();
    const { host } = root();
    // A tour that is over can leave it in a dialog of the site, which would take the beacons with it.
    if (host && host.parentNode !== document.body && !root().querySelector('.card:not(.tip)')) {
      host.removeAttribute('popover');
      document.body.append(host);
    }
    for (const beacon of beacons) {
      if (!beacon.element?.isConnected || !isVisible(beacon.element)) attach(beacon, context.find(beacon.spot.element) ?? undefined);
      const { element } = beacon;
      if (element) {
        beacon.wasFound = true;
        beacon.scale = scaleOf(element);
        const rect = rectOf(element, beacon.scale);
        const cover = host && isVisible(element) && overlaps(rect, viewRect()) ? coverOf(element, rect, host) : undefined;
        beacon.isCovered = !!cover;
        // Behind a dialog, the keyboard has no business either.
        if (cover?.closest('dialog,[role=dialog],[role=alertdialog],[aria-modal=true]')) attach(beacon, undefined);
      } else if (!beacon.wasFound && lastLook - startedAt > PATIENCE_MS) {
        beacon.wasFound = true;
        context.emit({ type: 'guide_lost', stepId: beacon.spot.id });
      }
    }
    lookMs = performance.now() - from;
  });
  const lookSoon = () => {
    timer ??= setTimeout(look, Math.max(LOOK_EVERY_MS, 5 * lookMs));
  };

  /** First reads everything, then writes: a browser that has to go back and forth makes the page slow to scroll. */
  function draw(): void {
    const view = viewRect();
    const zoom = `${1 / zoomOf(root().host.parentElement!)}`;
    for (const beacon of beacons) {
      const { element } = beacon;
      beacon.rect = element && isVisible(element) && !element.closest(TOP_LAYER) ? rectOf(element, beacon.scale) : undefined;
    }
    // A page that moves or filters its body has its own origin for what is fixed.
    const origin = layer.getBoundingClientRect();
    const box = open && { width: open.card.offsetWidth, height: open.body.scrollHeight };

    if (layer.style.zoom !== zoom) layer.style.zoom = zoom;
    for (const beacon of beacons) {
      const { rect, button: dot, spot } = beacon;
      if (dot.hidden !== !rect) dot.hidden = !rect;
      if (!rect) {
        if (open?.beacon === beacon) close();
        continue;
      }
      const isInView = overlaps(rect, view);
      const isOff = beacon.isClipped || beacon.isCovered;
      if (dot.classList.contains('off') !== isOff) dot.classList.toggle('off', isOff);
      const at = center(spot.side, rect);
      // An element at the edge of the window keeps its beacon in the window.
      const within = (value: number, from: number, size: number) => Math.max(from + SIZE / 2, Math.min(value, from + size - SIZE / 2));
      const left = Math.round(within(at.left, view.left, view.width) - SIZE / 2);
      const top = Math.round(within(at.top, view.top, view.height) - SIZE / 2);
      const to = isInView ? `translate(${left - origin.left}px,${top - origin.top}px)` : PARKED;
      if (beacon.at !== to) dot.style.transform = beacon.at = to;
      if (isInView && !isOff && !shown) {
        shown = true;
        context.emit({ type: 'guide_shown' });
      }
      if (open?.beacon !== beacon) continue;
      // Scrolled away: whoever scrolls is done reading.
      if (!isInView) {
        close();
        continue;
      }
      const from = { left, top, width: SIZE, height: SIZE };
      // Around both: on another side, the tip must not cover the element.
      const placed = place(around(from, rect), box!, view, spot.side);
      moveTo(open.card, { left: placed.left - origin.left, top: placed.top - origin.top });
      open.body.style.maxHeight = `${placed.height}px`;
      // A long text scrolls, and the keyboard has to get there too.
      open.body.tabIndex = box!.height > placed.height ? 0 : -1;
      const isBeside = placed.side === 'left' || placed.side === 'right';
      open.arrow.hidden = overlaps(placed, from);
      const along = (start: number, size: number, cardStart: number, length: number) => Math.max(14, Math.min(start + size / 2 - cardStart - 7, length - 28));
      moveTo(open.arrow, {
        left: isBeside ? (placed.side === 'right' ? -7 : placed.width - 7) : along(left, SIZE, placed.left, placed.width),
        top: isBeside ? along(top, SIZE, placed.top, placed.height) : placed.side === 'bottom' ? -7 : placed.height - 7,
      });
    }
  }

  const follow = safe(() => {
    frame = requestAnimationFrame(follow);
    // The site replaced the whole page.
    if (!layer.isConnected) mount();
    if (Date.now() - lastLook > LOOK_ANYWAY_MS) lookSoon();
    draw();
  });

  const clipping = globalThis.IntersectionObserver && new IntersectionObserver(safe((entries: IntersectionObserverEntry[]) => {
    for (const { target, isIntersecting } of entries) for (const beacon of beacons) if (beacon.element === target) beacon.isClipped = !isIntersecting;
  }));
  const watcher = new MutationObserver(lookSoon);

  beacons = hotspots.filter((spot) => spot.keepAfterOpen || !opened.includes(spot.id)).map(makeBeacon);
  layer.append(...beacons.map((beacon) => beacon.button));
  mount();
  watcher.observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
  addEventListener('scroll', lookSoon, { capture: true, passive: true, signal });
  addEventListener('resize', lookSoon, { signal });
  addEventListener('pointerdown', safe((event: Event) => {
    if (open && !event.composedPath().some((node) => node === open!.card || node === open!.beacon.button)) close();
  }), { capture: true, signal });
  // On the way up: a menu of the page that closes on Escape goes first.
  addEventListener('keydown', safe((event: KeyboardEvent) => {
    if (!open || event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    close();
  }), { signal });
  look();
  follow();

  return {
    stop: remove,
    onRoute: safe(() => {
      // The rules decide about the new page too. The core asks them right after this, and starts the guide again.
      if (flow.targeting.trigger.type === 'page_load' && !context.asked) return end();
      close();
      lookSoon();
    }),
  };
};
