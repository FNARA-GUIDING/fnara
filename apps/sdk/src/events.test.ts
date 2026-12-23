import { expect, it } from 'vitest';
import { createEventQueue } from './events.js';

const person = { type: 'anonymous', id: 'a' } as const;

it('fills in the id, the time and the release, also when the release comes later', () => {
  const queue = createEventQueue();
  queue.add({ type: 'custom', name: 'early' }, person);
  queue.setRelease(12);
  queue.add({ type: 'custom', name: 'late' }, person);
  const [early, late] = queue.entries;
  expect(early).toEqual({ person, event: { type: 'custom', name: 'early', id: expect.any(String), at: expect.any(Number), release: 12 } });
  expect(late!.event.release).toBe(12);
  expect(late!.event.id).not.toBe(early!.event.id);
});

it('drops the oldest events instead of growing forever', () => {
  const queue = createEventQueue();
  for (let i = 0; i < 501; i++) queue.add({ type: 'custom', name: `${i}` }, person);
  expect(queue.entries).toHaveLength(500);
  expect(queue.entries[0]!.event).toMatchObject({ name: '1' });
});
