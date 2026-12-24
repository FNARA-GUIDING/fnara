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
