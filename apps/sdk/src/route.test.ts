import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchRoute } from './route.js';

const onChange = vi.fn();
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// Once per page, as in the core: there is no undo.
beforeAll(() => watchRoute(onChange));
beforeEach(async () => {
  history.replaceState(null, '', '/home');
  await settle();
  onChange.mockReset();
});

describe('watchRoute', () => {
  it.each<[string, () => void]>([
    ['pushState', () => history.pushState(null, '', '/a')],
    ['replaceState', () => history.replaceState(null, '', '/b')],
    ['a hash change', () => void (location.hash = 'c')],
  ])('sees %s once', async (_, go) => {
    go();
    await settle();
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('sees the back button', async () => {
    history.pushState(null, '', '/a');
    await settle();
    history.back();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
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
    history.back();
    await vi.waitFor(() => expect(onBack).toHaveBeenCalledOnce());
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
