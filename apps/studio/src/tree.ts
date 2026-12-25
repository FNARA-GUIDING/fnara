/** The elements of the page as the picker walks them: what takes up space, through open shadow roots, without our own. */
import { isOwnHost } from '@fnara/ui-primitives';

/** A press on a part of one of these is meant for the whole. */
const CONTROL = 'button,a[href],summary,label,[role=button],[role=link],[role=menuitem],[role=tab]';

/** Around it in the page as it is drawn: through slots and out of shadow roots. */
const parentOf = (element: Element): Element | undefined =>
  element.assignedSlot ?? element.parentElement ?? (element.getRootNode() as Partial<ShadowRoot>).host;

/** The element or the nearest one around it that has a box. One with `display: contents` has none. */
function boxed(element: Element): Element | undefined {
  let at: Element | undefined = element;
  while (at && !at.getClientRects().length) at = parentOf(at);
  return at;
}

/** Part of the studio or of the SDK, also inside their shadow roots. */
function inOurs(element: Element): boolean {
  for (let at: Element | undefined = element; at; at = parentOf(at)) if (isOwnHost(at)) return true;
  return false;
}

export function isShown(element: Element): boolean {
  const { width, height } = element.getBoundingClientRect();
  return width > 0 && height > 0 && element.checkVisibility?.({ visibilityProperty: true }) !== false;
}

/** Removed, or no longer drawn: by `display` or `visibility`. */
export const isGone = (element: Element): boolean =>
  !element.isConnected || !element.getClientRects().length || element.checkVisibility?.({ visibilityProperty: true }) === false;

/** The shown elements directly inside, also inside wrappers that take no space. A drawing is one element. */
export function kids(element: Element): Element[] {
  if (element.localName === 'svg') return [];
  const slotted = element.localName === 'slot' ? (element as HTMLSlotElement).assignedElements() : [];
  const inside = element.shadowRoot?.children ?? (slotted.length ? slotted : element.children);
  return [...inside].flatMap((child) => (isOwnHost(child) ? [] : isShown(child) ? [child] : kids(child)));
}

/** The nearest shown element around this one. None at the top of the page. */
export function up(element: Element): Element | undefined {
  const parent = parentOf(element);
  if (!parent || parent === document.body || parent === document.documentElement) return undefined;
  return isShown(parent) ? parent : up(parent);
}

export function sibling(element: Element, step: 1 | -1): Element | undefined {
  const all = kids(up(element) ?? document.body);
  const at = all.indexOf(element);
  return at < 0 ? undefined : all[at + step];
}

/**
 * What a pointer on `target` means, with the elements to step back down to: a drawing as a whole, and the button or link
 * around what was hit. Nothing for the page itself, and for our own elements.
 */
export function pointed(target: Element): { element: Element; below: Element[] } | undefined {
  const hit = boxed(target.closest('svg') ?? target);
  if (!hit || hit === document.body || hit === document.documentElement || inOurs(hit)) return undefined;
  const control = hit.closest(CONTROL);
  const element = control?.getClientRects().length ? control : hit;
  return { element, below: element === hit ? [] : [hit] };
}
