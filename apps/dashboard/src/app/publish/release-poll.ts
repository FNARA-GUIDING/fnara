import type { ReleaseInfo } from '@fnara/contracts';

/** The API gives up on a release after about 18 minutes. */
const LONGEST = 20 * 60_000;

/**
 * How long to wait before asking again about a release that is on its way, after `waited` milliseconds. A build takes a
 * few seconds. One that failed is tried again after 5, 15, 45, 135 seconds and more. Undefined: stop asking.
 */
export function pollDelay({ state, error }: Pick<ReleaseInfo, 'state' | 'error'>, waited: number): number | undefined {
  if (waited >= LONGEST) return undefined;
  if (state === 'queued' && error) return 15_000;
  if (waited < 20_000) return 2000;
  return waited < 120_000 ? 5000 : 15_000;
}
