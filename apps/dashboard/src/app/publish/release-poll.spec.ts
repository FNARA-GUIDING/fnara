import { describe, expect, it } from 'vitest';
import { pollDelay } from './release-poll';

describe('pollDelay', () => {
  const building = { state: 'building' as const, error: null };

  it('asks often at first, then less, then stops', () => {
    expect([0, 20_000, 120_000, 20 * 60_000].map((waited) => pollDelay(building, waited))).toEqual([2000, 5000, 15_000, undefined]);
  });

  it('asks less often while a failed build waits for the next try', () => {
    expect(pollDelay({ state: 'queued', error: 'The file could not be saved.' }, 0)).toBe(15_000);
  });
});
