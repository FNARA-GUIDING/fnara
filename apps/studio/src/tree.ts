/** The elements of the page as the picker walks them: what takes up space, through open shadow roots, without our own. */

/** A press on a part of one of these is meant for the whole. */
const CONTROL = 'button,a[href],summary,label,[role=button],[role=link],[role=menuitem],[role=tab]';

/** The studio's own elements, and those of the SDK. */
export const isOurs = (element: Element): boolean => String(element.getAttribute('id')).startsWith('fnara-');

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
  return [...inside].flatMap((child) => (isOurs(child) ? [] : isShown(child) ? [child] : kids(child)));
}

/** The nearest shown element around this one. None at the top of the page. */
export function up(element: Element): Element | undefined {
  const parent = element.assignedSlot ?? element.parentElement ?? (element.getRootNode() as Partial<ShadowRoot>).host;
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
  if (target === document.body || target === document.documentElement) return undefined;
  const hit = target.closest('svg') ?? target;
  const element = hit.closest(CONTROL) ?? hit;
  return isOurs(element) ? undefined : { element, below: element === hit ? [] : [hit] };
}
