import { typeOf } from './names.js';
import { merged } from './people.js';
import { progressFrom, type StoredEvent } from './save-events.js';

describe('traits', () => {
  it('are added, replaced, and removed with null', () => {
    expect(merged({ a: 1, b: 2, c: 3 }, { b: 'x', c: null, d: true })).toEqual({ a: 1, b: 'x', d: true });
  });

  it('never grow over the limit, but those that exist can change', () => {
    const full = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`t${i}`, i]));
    const after = merged(full, { t0: 'changed', more: 1 });
    expect([Object.keys(after).length, after.t0, after.more]).toEqual([100, 'changed', undefined]);
    expect(merged(full, { t0: null, more: 1 }).more).toBe(1);
  });

  it.each([
    [3, 'number'],
    [false, 'boolean'],
    ['pro', 'text'],
    ['2026-12-23', 'date'],
    ['2026-12-23T10:00:00.000Z', 'date'],
    ['2026-99-99', 'text'],
    ['2026', 'text'],
  ])('%j is a %s', (value, type) => expect(typeOf(value)).toBe(type));
});

describe('progress from events', () => {
  const event = (type: string, at: number, extra = {}, flowId: string | null = 'f') =>
    ({ projectId: 'p', endUserId: 'e', flowId, event: { id: '', release: 1, at, type, ...extra } }) as unknown as StoredEvent;

  it('follows the order in which things happened, not the order of arrival', () => {
    const [progress, ...others] = progressFrom([
      event('step_viewed', 40, { stepId: 'two' }),
      event('guide_shown', 10),
      event('step_viewed', 20, { stepId: 'one' }),
    ]);
    expect(others).toEqual([]);
    expect(progress).toMatchObject({ state: 'started', stepId: 'two', timesShown: 1, firstShownAt: new Date(10), lastShownAt: new Date(40) });
  });

  it('stays completed when the guide is shown and closed again', () => {
    const [progress] = progressFrom([event('guide_completed', 10), event('guide_shown', 20), event('guide_dismissed', 30)]);
    expect(progress).toMatchObject({ state: 'completed', finishedAt: new Date(10) });
  });

  it('says nothing for other events or a guide that does not exist', () => {
    expect(progressFrom([event('guide_lost', 1, { stepId: 's' }), event('guide_shown', 1, {}, null)])).toEqual([]);
  });
});
