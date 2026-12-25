import { attribute } from './dom.js';

export const OVERLAY_ROOT_ID = 'fnara-overlay-root';
export const BANNER_ROOT_ID = 'fnara-banner-root';

/** The shadow hosts that this bundle made, such as the studio's own. */
export const madeHosts = new WeakSet<Element>();

/**
 * A shadow host of the SDK or of the studio. By the element or its whole id: a website may have ids that start the
 * same way.
 */
export const isOwnHost = (element: Element): boolean =>
  // On a form, `element.id` can be a field with that name.
  madeHosts.has(element) || [OVERLAY_ROOT_ID, BANNER_ROOT_ID].includes(attribute(element, 'id')!);
