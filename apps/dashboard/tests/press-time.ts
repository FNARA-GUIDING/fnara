import type { Page } from '@playwright/test';

/**
 * From now on, presses happen at the time that the test says, so a slow machine changes nothing. Gives the function
 * that says it.
 */
export const pressTime = async (page: Page) => {
  const set = (at: number) => page.evaluate((at) => Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get: () => at }), at);
  await set(10_000);
  return set;
};
