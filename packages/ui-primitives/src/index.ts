import { madeHosts } from './root-ids.js';
import { addStyles } from './styles.js';

export { addStyles } from './styles.js';
export { attribute, read, rootOf } from './dom.js';
export { center, place, type Placed, type Rect } from './place.js';
export { OVERLAY_ROOT_ID, BANNER_ROOT_ID, isOwnHost } from './root-ids.js';
export { findElement, waitForElement, type FoundElement, type WaitOptions } from './find-element.js';
/** How an element is called, for the studio. */
export { nameOf, roleOf } from './find-element.js';
/** Studio only. Bundlers drop it from the SDK because the SDK never imports it. */
export { describeElement, isGeneratedId } from './describe-element.js';

/** Design tokens, exposed as CSS custom properties inside a shadow root. */
export const tokens = {
  '--fnara-color-bg': '#ffffff',
  '--fnara-color-fg': '#1e1a35',
  '--fnara-color-accent': '#4f46e5',
  '--fnara-radius': '12px',
  '--fnara-z': '2147483000',
} as const;

export function tokensToCss(selector = ':host'): string {
  const body = Object.entries(tokens).map(([k, v]) => `${k}:${v};`).join('');
  return `${selector}{${body}}`;
}

/** Returns the shadow root of a fixed host element, creating the host on first use. */
export function ensureShadowRoot(id: string, doc: Document = document): ShadowRoot {
  let host = doc.getElementById(id);
  if (!host) {
    host = doc.createElement('div');
    host.id = id;
    doc.body.appendChild(host);
  }
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  addStyles(root, tokensToCss());
  madeHosts.add(host);
  return root;
}
