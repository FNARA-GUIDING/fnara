import type { Rect } from '@fnara/ui-primitives';

/** The CSS `zoom` of the element and all around it. */
export function zoomOf(element: Element): number {
  // Not in Chrome before 128 and Safari before 26.4.
  if (element.currentCSSZoom) return element.currentCSSZoom;
  let zoom = 1;
  for (let at: Element | null = element; at; at = at.parentElement) zoom *= +getComputedStyle(at).zoom || 1;
  return zoom;
}

const frameOf = (element: Element) => element.ownerDocument !== document && element.ownerDocument.defaultView?.frameElement;

/** From a rect of the browser to pixels of this window. */
export function scaleOf(element: Element): number {
  const frame = frameOf(element);
  // Browsers without `currentCSSZoom` leave the zoom out of a rect, and do not pass it on to what is in an iframe.
  if (!element.currentCSSZoom) return zoomOf(element);
  return frame ? zoomOf(frame) : 1;
}

/** Where the element is in this window, also from inside an iframe. Pass the `scale` to ask many times. */
export function rectOf(element: Element, scale = scaleOf(element)): Rect {
  const frame = frameOf(element);
  const zoom = frame ? zoomOf(frame) : 1;
  const rect = element.getBoundingClientRect();
  const around = frame && rectOf(frame);
  return {
    left: rect.left * scale + (around ? around.left + frame.clientLeft * zoom : 0),
    top: rect.top * scale + (around ? around.top + frame.clientTop * zoom : 0),
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

/** What the person sees: less than the window when a phone shows its keyboard. */
export function viewRect(): Rect {
  const view = globalThis.visualViewport;
  if (!view) return { left: 0, top: 0, width: innerWidth, height: innerHeight };
  return { left: view.offsetLeft, top: view.offsetTop, width: view.width, height: view.height };
}

export function moveTo(element: HTMLElement, { left, top }: { left: number; top: number }): void {
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
}

/** What has the focus, also inside a shadow root of the page. */
export function focused(): Element | null {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element === document.body ? null : element;
}
