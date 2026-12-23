import type { ElementTarget } from '@fnara/contracts';

/** Null when nothing matches, or more than one element does. */
export type FindElement = (target: ElementTarget) => Element | null;

/** The finder comes with its own ticket (#9). Until then every element counts as missing. */
export const findElement: FindElement = () => null;
