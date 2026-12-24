import type { ElementTarget } from '@fnara/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { locate } from './locate.js';

const css = (value: string): ElementTarget => ({ selectors: [{ kind: 'css', value }], grade: 'stable' });
/** What one search of a big page takes. */
const LOOK_MS = 100;
let now = 0;

const find = vi.fn((target: ElementTarget) => {
  now += LOOK_MS;
  return document.querySelector(target.selectors[0]!.value);
});
const waitFor = vi.fn((target: ElementTarget) => Promise.resolve({ element: find(target), grade: 'stable' as const }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  // The fake clock stands still while code runs.
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  // jsdom has no layout, so every element is hidden.
  document.body.innerHTML = '<p>Hidden</p><button>Open</button>';
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('looks less often for a hidden element when a look takes long', async () => {
  const found = locate(css('p'), { find, waitFor, timeoutMs: 5000, signal: new AbortController().signal });
  await vi.advanceTimersByTimeAsync(5000);
  expect(await found).toBeUndefined();
  expect(find.mock.calls.length).toBeLessThanOrEqual(11);
});

it('hovers less often too, and clicks once', async () => {
  const more = { find, waitFor: () => new Promise<never>(() => {}), timeoutMs: 5000, signal: new AbortController().signal };
  const button = document.querySelector('button')!;
  const hovered = vi.fn();
  const clicked = vi.fn();
  const onClick = vi.fn();
  button.addEventListener('mouseover', hovered);
  button.addEventListener('click', clicked);
  void locate(css('p'), { ...more, reveal: { action: 'hover', element: css('button') } });
  await vi.advanceTimersByTimeAsync(5000);
  expect(hovered.mock.calls.length).toBeGreaterThan(3);
  expect(hovered.mock.calls.length).toBeLessThanOrEqual(6);
  void locate(css('p'), { ...more, onClick, reveal: { action: 'click', element: css('button') } });
  await vi.advanceTimersByTimeAsync(5000);
  expect(clicked).toHaveBeenCalledOnce();
  expect(onClick).toHaveBeenCalledOnce();
});
