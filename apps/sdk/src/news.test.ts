import type { Release } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { expect, it, vi } from 'vitest';
import { createNews } from './news.js';
import type { PlayerContext } from './players.js';

const base = fixture as Release;
const daysAgo = (id: string, days: number) => ({ ...base.updates[0]!, id, publishAt: new Date(Date.now() - days * 24 * 3_600_000).toISOString() });
const saveOpened = vi.fn();
const news = (opened: string[] = []) =>
  createNews({ release: { ...base, updates: [daysAgo('old', 31), daysAgo('a', 2), daysAgo('later', -1), daysAgo('b', 1)] }, opened, saveOpened } as unknown as PlayerContext);

it('lists what is published, newest first, and counts what is new', () => {
  expect(news().updates.map(({ id }) => id)).toEqual(['b', 'a', 'old']);
  expect(news().count()).toBe(2);
  expect(news(['a']).count()).toBe(1);
});

it('remembers what was seen, without updates that are gone or old', () => {
  const mine = news(['gone', 'a']);
  mine.see();
  expect(saveOpened.mock.calls).toEqual([[[]], [['b', 'a']]]);
  expect(mine.count()).toBe(0);
  mine.see();
  expect(saveOpened).toHaveBeenCalledTimes(2);
});
