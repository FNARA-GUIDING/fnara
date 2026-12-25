import { afterEach, expect, it, vi } from 'vitest';
import { createOpened } from './opened.js';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('remembers the opened hotspots of each guide over a page load, until they are forgotten', () => {
  createOpened('pk').save('a', ['one']);
  createOpened('pk').save('b', ['two', 'three']);
  expect(createOpened('pk').of('a')).toEqual(['one']);
  expect(createOpened('other').of('a')).toEqual([]);
  createOpened('pk').save('a', []);
  expect(createOpened('pk').of('a')).toEqual([]);
  expect(createOpened('pk').of('b')).toEqual(['two', 'three']);
  createOpened('pk').clear();
  expect(createOpened('pk').of('b')).toEqual([]);
});

it('works for this page when storage is blocked, and with storage that is not ours', () => {
  localStorage.setItem('fnara:pk:opened', '{');
  const opened = createOpened('pk');
  expect(opened.of('a')).toEqual([]);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  localStorage.clear();
  opened.save('a', ['one']);
  expect(opened.of('a')).toEqual(['one']);
});

it('keeps a spot that another tab writes over, until it is forgotten', () => {
  const here = createOpened('pk');
  const there = createOpened('pk');
  here.save('a', ['one']);
  const before = localStorage.getItem('fnara:pk:opened')!;
  here.save('a', ['one', 'two']);
  here.save('b', ['three']);
  // The other tab writes what it read before.
  localStorage.setItem('fnara:pk:opened', before);
  expect(there.of('a')).toEqual(['one', 'two']);
  expect(there.of('b')).toEqual(['three']);

  there.save('a', []);
  expect(createOpened('pk').of('a')).toEqual([]);
  expect(createOpened('pk').of('b')).toEqual(['three']);
  createOpened('pk').clear();
  expect(localStorage.length).toBe(0);
});

it('reads what was stored without a key for each spot', () => {
  localStorage.setItem('fnara:pk:opened', JSON.stringify({ a: ['one'] }));
  expect(createOpened('pk').of('a')).toEqual(['one']);
});
