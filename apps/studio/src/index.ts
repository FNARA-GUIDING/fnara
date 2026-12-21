import { BANNER_ROOT_ID, ensureShadowRoot } from '@fnara/ui-primitives';

/** Studio entry stub. Loaded by the SDK at runtime through a script tag. */
export function start(): void {
  ensureShadowRoot(BANNER_ROOT_ID);
}

start();
