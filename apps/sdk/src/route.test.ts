import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchRoute } from './route.js';

const onChange = vi.fn();
/**
 * After the checks that `watchRoute` has queued: timers of the same delay run in the order they were set. A timer with a
 * longer delay can overtake a check on a busy machine.
 */
const settle = () => new Promise((resolve) => setTimeout(resolve));
/** A second report may come a little late, so wait for one before saying that there was only one. */
const quiet = () => new Promise((resolve) => setTimeout(resolve, 20));
/** A hash change and going back tell the page later. `watchRoute` listens first, so its check is queued by then. */
const heard = (type: 'hashchange' | 'popstate') => new Promise((resolve) => addEventListener(type, resolve, { once: true }));

// Once per page, as in the core: there is no undo.
beforeAll(() => watchRoute(onChange));
beforeEach(async () => {
  history.replaceState(null, '', '/home');
  await settle();
  onChange.mockReset();
});

describe('watchRoute', () => {
  it.each<[string, () => unknown]>([
    ['pushState', () => history.pushState(null, '', '/a')],
    ['replaceState', () => history.replaceState(null, '', '/b')],
    [
      'a hash change',
      () => {
        const changed = heard('hashchange');
        location.hash = 'c';
        return changed;
      },
    ],
  ])('sees %s once', async (_, go) => {
    await go();
    await settle();
    await quiet();
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('sees the back button', async () => {
    history.pushState(null, '', '/a');
    await settle();
    const back = heard('popstate');
    history.back();
    await back;
    await settle();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('sees the back button when the page froze its history', async () => {
    const { pushState, replaceState } = history;
    const onBack = vi.fn();
    const frozen = vi.spyOn(globalThis, 'history', 'get');
    frozen.mockReturnValue(Object.freeze({ pushState, replaceState }) as unknown as History);
    expect(() => watchRoute(onBack)).toThrow();
    frozen.mockRestore();
    history.pushState(null, '', '/a');
    history.pushState(null, '', '/b');
    const back = heard('popstate');
    history.back();
    await back;
    await settle();
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('does not count the same address', async () => {
    history.replaceState({ scroll: 10 }, '');
    await settle();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('changes nothing for the page, even when the callback throws', async () => {
    onChange.mockImplementation(() => {
      throw new Error('SDK bug');
    });
    history.pushState({ a: 1 }, '', '/a');
    expect(history.state).toEqual({ a: 1 });
    expect(location.pathname).toBe('/a');
    await settle();
    expect(onChange).toHaveBeenCalled();
    // Errors of the browser itself still reach the page.
    expect(() => history.pushState(null, '', 'https://elsewhere.example.com/')).toThrow();
  });
});
