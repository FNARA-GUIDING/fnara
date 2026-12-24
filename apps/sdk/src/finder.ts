import type { ElementTarget } from '@fnara/contracts';
import { findElement as find } from '@fnara/ui-primitives';

/** Null when nothing matches, or more than one element does. */
export type FindElement = (target: ElementTarget) => Element | null;

/** Looks once. Drops the grade: use `waitForElement` when it matters how far the match can be trusted. */
export const findElement: FindElement = (target) => find(target).element;

/** Takes up space on the page. It may still be scrolled out of view. */
export const isVisible = (element: Element | null): element is Element =>
  !!element?.getClientRects().length && element.checkVisibility?.({ visibilityProperty: true }) !== false;

export { waitForElement } from '@fnara/ui-primitives';
