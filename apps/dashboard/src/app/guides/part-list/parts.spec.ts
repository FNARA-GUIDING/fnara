import { signal } from '@angular/core';
import { Parts } from './parts';

const start = (...ids: string[]) => {
  const all = signal<{ id: string; note?: string }[]>(ids.map((id) => ({ id })));
  const parts = new Parts(all, (change) => all.update(change));
  return { parts, ids: () => all().map(({ id }) => id), all };
};

it('starts at the first one, and goes on to the next when the chosen one is gone', () => {
  const { parts } = start('a', 'b', 'c');
  expect(parts.selected()?.id).toBe('a');
  parts.select('b');
  parts.remove('b');
  expect(parts.selected()?.id).toBe('c');
  parts.remove('c');
  expect(parts.selected()?.id).toBe('a');
  parts.remove('a');
  expect(parts.selected()).toBeUndefined();
  parts.insert(0, { id: 'd' });
  expect(parts.selected()?.id).toBe('d');
});

it('keeps the chosen one while the order changes', () => {
  const { parts, ids } = start('a', 'b', 'c');
  parts.select('a');
  parts.move(0, 2);
  expect(ids()).toEqual(['b', 'c', 'a']);
  expect(parts.index()).toBe(2);
  parts.move(2, 1);
  expect(ids()).toEqual(['b', 'a', 'c']);
});

it('changes one and leaves out what is undefined', () => {
  const { parts, all } = start('a', 'b');
  parts.edit('b', { note: 'x' });
  expect(all()).toEqual([{ id: 'a' }, { id: 'b', note: 'x' }]);
  parts.edit('b', { note: undefined });
  expect('note' in all()[1]!).toBe(false);
});
