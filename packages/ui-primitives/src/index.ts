export { OVERLAY_ROOT_ID, BANNER_ROOT_ID } from './root-ids.js';
export { findElement, waitForElement, type FoundElement, type WaitOptions } from './find-element.js';
/** Studio only. Bundlers drop it from the SDK because the SDK never imports it. */
export { describeElement } from './describe-element.js';

/** Design tokens, exposed as CSS custom properties inside a shadow root. */
export const tokens = {
  '--fnara-color-bg': '#ffffff',
  '--fnara-color-fg': '#111827',
  '--fnara-color-accent': '#4f46e5',
  '--fnara-radius': '8px',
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
  if (!root.querySelector('style[data-fnara-tokens]')) {
    const style = doc.createElement('style');
    style.setAttribute('data-fnara-tokens', '');
    style.textContent = tokensToCss();
    root.appendChild(style);
  }
  return root;
}
