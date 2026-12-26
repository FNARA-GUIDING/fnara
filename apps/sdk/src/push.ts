import { isOwnHost } from '@fnara/ui-primitives';
type Side = 'top' | 'bottom';

/** The site may add a header, or fix one while the person scrolls. Not looked for more often than this. */
const LOOK_EVERY_MS = 100;
/** A slow page is looked at less often, so that this takes at most a twentieth of its time. */
const REST = 20;

/** Sets a style of the site, and can put back what was there. `!important`, because the site may use that too. */
function override(element: HTMLElement, name: string, value: string) {
  const { style } = element;
  const had = element.hasAttribute('style');
  const before = [style.getPropertyValue(name), style.getPropertyPriority(name)] as const;
  style.setProperty(name, value, 'important');
  const mine = style.getPropertyValue(name);
  return {
    isMine: () => style.getPropertyValue(name) === mine && style.getPropertyPriority(name) === 'important',
    undo() {
      // The site changed it since: that is newer than what was there before.
      if (this.isMine()) style.setProperty(name, ...before);
      if (!had && !style.length) element.removeAttribute('style');
    },
  };
}

/** Does it stick to the window, and not to a box of the page? */
function sticksToWindow(element: Element, isSticky: boolean): boolean {
  for (let at = element.parentElement; at && at !== document.body && at !== document.documentElement; at = at.parentElement) {
    const { overflowX, overflowY, transform, filter, perspective } = getComputedStyle(at);
    if (isSticky ? /auto|scroll|hidden/.test(overflowX + overflowY) : `${transform}${filter}${perspective}`.replace(/none/g, '')) return false;
  }
  return true;
}

/**
 * How far this element of the site is from that edge, when it has to make room there: a header, a side bar, a chat button.
 * Undefined for the rest. Menus and dialogs that a script puts beside something must stay where they are.
 */
function distance(element: HTMLElement, side: Side): number | undefined {
  const style = getComputedStyle(element);
  const isSticky = style.position === 'sticky';
  if (style.position !== 'fixed' && !isSticky) return undefined;
  const at = parseFloat(style[side]);
  // `auto`
  if (Number.isNaN(at)) return undefined;
  if (!isSticky) {
    const { offsetWidth: width, offsetHeight: height } = element;
    if (!width || !height) return undefined;
    // The dark page behind a dialog. The banner lies over its edge.
    if (width >= innerWidth && height >= innerHeight) return undefined;
    // The browser gives a number for both edges, whatever the site set. Far from this one, it sticks to the other.
    if (at > innerHeight / 4) return undefined;
    const isBar = width >= innerWidth / 2;
    if (!isBar && (style.transform !== 'none' || element.style[side])) return undefined;
  }
  return sticksToWindow(element, isSticky) ? at : undefined;
}

/**
 * Moves the page away from an edge of the window, with what the site fixed there.
 *
 * A border on `html`, and not a margin or a padding: a page that is exactly as high as the window then gets smaller.
 */
export function createPush(side: Side) {
  const moved = new Map<HTMLElement, { from: number; style: ReturnType<typeof override> }>();
  let page: ReturnType<typeof override>[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let restMs = LOOK_EVERY_MS;

  function look(): void {
    timer = undefined;
    const from = performance.now();
    for (const [element, { style }] of moved) {
      const isStill = element.isConnected && style.isMine() && /fixed|sticky/.test(getComputedStyle(element).position);
      if (isStill) continue;
      style.undo();
      moved.delete(element);
    }
    // First reads everything, then writes.
    const found: [HTMLElement, number][] = [];
    for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
      // Not a drawing: those are never fixed.
      if (moved.has(element) || !element.style || isOwnHost(element)) continue;
      const at = distance(element, side);
      if (at !== undefined) found.push([element, at]);
    }
    for (const [element, at] of found) moved.set(element, { from: at, style: override(element, side, `${at + size}px`) });
    restMs = Math.max(LOOK_EVERY_MS, REST * (performance.now() - from));
  }

  function undo(): void {
    for (const { style } of moved.values()) style.undo();
    moved.clear();
    for (const style of page.reverse()) style.undo();
    page = [];
  }

  const watcher = new MutationObserver(() => {
    timer ??= setTimeout(look, restMs);
  });

  /** After the window changed its size, the site may have other places for its things. */
  function resize(): void {
    if (!size) return;
    const now = size;
    size = 0;
    set(now);
  }

  function set(pixels: number): void {
    if (pixels === size) return;
    undo();
    size = pixels;
    const html = document.documentElement;
    const scroll = parseFloat(getComputedStyle(html).getPropertyValue(`scroll-padding-${side}`)) || 0;
    page = [
      override(html, 'box-sizing', 'border-box'),
      override(html, `border-${side}`, `${size}px solid transparent`),
      // A link to a place on the page must not end below the banner.
      override(html, `scroll-padding-${side}`, `${scroll + size}px`),
    ];
    look();
    watcher.observe(document.body, { childList: true, subtree: true, attributeFilter: ['class', 'style', 'hidden'] });
  }

  addEventListener('resize', resize);
  return {
    set,
    remove(): void {
      watcher.disconnect();
      clearTimeout(timer);
      removeEventListener('resize', resize);
      undo();
    },
  };
}
