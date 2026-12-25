/** The elements of the page as the picker walks them: what takes up space, through open shadow roots, without our own. */
import { isOwnHost, read, rootOf } from '@fnara/ui-primitives';

// An element of the page can be a form, whose fields hide what the DOM calls the same: see `read`.

/** A press on a part of one of these is meant for the whole. */
const CONTROL = 'button,a[href],summary,label,[role=button],[role=link],[role=menuitem],[role=tab]';

/** Around it in the page as it is drawn: through slots and out of shadow roots. */
const parentOf = (element: Element): Element | undefined =>
  read(element, 'assignedSlot') ?? read(element, 'parentElement') ?? (rootOf(element) as Partial<ShadowRoot>).host;

const hasBox = (element: Element) => !!Element.prototype.getClientRects.call(element).length;

const isVisible = (element: Element) => Element.prototype.checkVisibility?.call(element, { visibilityProperty: true }) !== false;

const closest = (element: Element, css: string): Element | null => Element.prototype.closest.call(element, css);

/** The element or the nearest one around it that has a box. One with `display: contents` has none. */
function boxed(element: Element): Element | undefined {
  let at: Element | undefined = element;
  while (at && !hasBox(at)) at = parentOf(at);
  return at;
}

/** Part of the studio or of the SDK, also inside their shadow roots. */
function inOurs(element: Element): boolean {
  for (let at: Element | undefined = element; at; at = parentOf(at)) if (isOwnHost(at)) return true;
  return false;
}

export function isShown(element: Element): boolean {
  const { width, height } = Element.prototype.getBoundingClientRect.call(element);
  return width > 0 && height > 0 && isVisible(element);
}

/** Removed, or no longer drawn: by `display` or `visibility`. */
export const isGone = (element: Element): boolean =>
  !read(element, 'isConnected') || !hasBox(element) || !isVisible(element);

/** The shown elements directly inside, also inside wrappers that take no space. A drawing is one element. */
export function kids(element: Element): Element[] {
  const name = read(element, 'localName');
  if (name === 'svg') return [];
  const slotted = name === 'slot' ? (element as HTMLSlotElement).assignedElements() : [];
  const inside = read(element, 'shadowRoot')?.children ?? (slotted.length ? slotted : read(element, 'children'));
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
  const hit = boxed(closest(target, 'svg') ?? target);
  if (!hit || hit === document.body || hit === document.documentElement || inOurs(hit)) return undefined;
  const control = closest(hit, CONTROL);
  const element = control && hasBox(control) ? control : hit;
  return { element, below: element === hit ? [] : [hit] };
}
