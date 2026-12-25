import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProgressStore } from './progress.js';
import { storage } from './storage.js';

const KEY = 'fnara:demo:progress';
const NOW = 1_800_000_000_000;

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

/** Another tab, such as one that is just loading, that writes what it read before `meanwhile` happened here. */
function otherTabWrites(meanwhile: () => void, write: (other: ReturnType<typeof createProgressStore>) => void = (other) => other.visit(NOW)) {
  const before = localStorage.getItem(KEY);
  const other = createProgressStore('demo');
  meanwhile();
  const get = Storage.prototype.getItem;
  const stale = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
    return key === KEY ? before : get.call(this, key);
  });
  write(other);
  stale.mockRestore();
}

const tab = () => createProgressStore('demo');

describe('tabs that write at the same time', () => {
  it.each([
    ['guide_dismissed', 'dismissed'],
    ['guide_completed', 'completed'],
  ] as const)('keep the ending of a guide (%s)', (type, state) => {
    const here = tab();
    here.record('tour', 'guide_shown', NOW);
    otherTabWrites(() => here.record('tour', type, NOW + 1));
    expect(tab().read().flows['tour']).toMatchObject({ state, shownAt: NOW, endedAt: NOW + 1, unconfirmed: true });
  });

  it('keep when a guide was last dismissed, which decides when it comes back', () => {
    const here = tab();
    here.record('tour', 'guide_dismissed', NOW);
    otherTabWrites(() => here.record('tour', 'guide_dismissed', NOW + 5));
    expect(tab().read().flows['tour']).toMatchObject({ state: 'dismissed', endedAt: NOW + 5 });
  });

  it.each([
    ['before', true, false],
    ['after', false, true],
    ['before and after', true, true],
    ['not at all', false, false],
  ])('never give a person what another one did %s an old copy without a name was written', (_, before, after) => {
    const here = tab();
    here.record('tips', 'guide_shown', NOW);
    const act = (flowId: string) => {
      here.record(flowId, 'guide_completed', NOW);
      here.tick(flowId, 'invite', true);
    };
    otherTabWrites(() => {
      here.identify('lina');
      if (before) act('first');
    });
    if (after) act('second');

    // True: the SDK then also forgets the opened hotspots, which have no name of their own.
    expect(tab().identify('sam')).toBe(true);
    expect(tab().read().flows).toEqual({});
    expect(tab().items('first')).toEqual({});
    expect(tab().items('second')).toEqual({});
    expect(storage.keys(`${KEY}:`)).toEqual([]);
  });

  it('never give a person what another one did after an old copy with their own name was written', () => {
    const here = tab();
    here.identify('sam');
    otherTabWrites(() => {
      here.identify('lina');
      here.record('tour', 'guide_completed', NOW);
    });
    expect(tab().identify('sam')).toBe(true);
    expect(tab().read().flows).toEqual({});
  });

  it('forget an old copy of the person before', () => {
    tab().identify('lina');
    tab().record('tour', 'guide_completed', NOW);
    const stale = localStorage.getItem(KEY)!;
    tab().identify('sam');
    localStorage.setItem(KEY, stale);
    expect(tab().identify('sam')).toBe(true);
    expect(tab().read().flows).toEqual({});
  });

  it('keep what a person did just before signing in', () => {
    const here = tab();
    here.record('tour', 'guide_completed', NOW);
    here.tick('list', 'invite', true);
    expect(here.identify('lina')).toBe(false);
    expect(tab().read().flows['tour']).toMatchObject({ state: 'completed' });
    expect(tab().items('list')).toEqual({ invite: true });
    here.reset();
    expect(localStorage.length).toBe(0);
    expect(tab().identify('sam')).toBe(false);
  });

  it('give a person their own back after such a copy', () => {
    const here = tab();
    here.visit(NOW);
    otherTabWrites(() => {
      here.identify('lina');
      here.record('tour', 'guide_completed', NOW);
    });
    tab().identify('lina');
    expect(tab().read().flows['tour']).toMatchObject({ state: 'completed' });
  });

  it.each([
    ['this tab wrote', (here: ReturnType<typeof createProgressStore>) => here.visit(NOW + 1)],
    ['this tab read', (here: ReturnType<typeof createProgressStore>) => here.read()],
  ])('are noticed by a tab, also when the progress is again what %s last', (_, look) => {
    const here = tab();
    here.visit(NOW);
    look(here);
    const before = localStorage.getItem(KEY)!;
    tab().record('tour', 'guide_dismissed', NOW + 2);
    // Written over with exactly what this tab saw last: only the key tells.
    localStorage.setItem(KEY, before);
    expect(here.read().flows['tour']).toMatchObject({ state: 'dismissed' });
  });

  it('are noticed by a tab that writes over them itself', () => {
    const here = tab();
    here.visit(NOW);
    const before = localStorage.getItem(KEY);
    const get = Storage.prototype.getItem;
    tab().record('tour', 'guide_dismissed', NOW + 1);
    // Its read came before the other tab's write, and its write after it.
    const stale = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      return key === KEY ? before : key.endsWith(':kept') ? null : get.call(this, key);
    });
    here.visit(NOW + 2);
    stale.mockRestore();
    expect(here.read().flows['tour']).toMatchObject({ state: 'dismissed' });
  });

  it('do not make a tab go through the storage again while nothing changed', () => {
    const here = tab();
    here.record('tour', 'guide_shown', NOW);
    here.read();
    const keys = vi.spyOn(storage, 'keys');
    here.visit(NOW + 1);
    here.visit(NOW + 2);
    here.read();
    expect(keys).not.toHaveBeenCalled();
  });

  it('keep a guide that showed for the first time', () => {
    const here = tab();
    here.visit(NOW);
    otherTabWrites(() => here.record('tour', 'guide_shown', NOW));
    expect(tab().read().flows['tour']).toEqual({ state: 'started', shownAt: NOW });
  });

  it('keep when a finished guide showed again, which the limits count', () => {
    const here = tab();
    here.record('tour', 'guide_dismissed', NOW);
    otherTabWrites(() => here.record('tour', 'guide_shown', NOW + 5));
    expect(tab().read().flows['tour']).toMatchObject({ state: 'dismissed', shownAt: NOW + 5 });
  });

  it('keep a finished checklist item', () => {
    const here = tab();
    here.visit(NOW);
    otherTabWrites(() => here.tick('list', 'invite', true));
    expect(tab().items('list')).toEqual({ invite: true });
  });

  it('keep what another tab added while the answer of the server was taken in', () => {
    const here = tab();
    here.identify('lina');
    otherTabWrites(
      () => here.record('survey', 'guide_dismissed', Date.now()),
      (other) => {
        // It listed the keys before this one was there.
        vi.spyOn(storage, 'keys').mockReturnValueOnce([]);
        other.merge('lina', [], new Set(), {}, Date.now());
      },
    );
    expect(tab().read().flows['survey']).toMatchObject({ state: 'dismissed' });
  });

  it('do not bring back what was reset, or belongs to another person', () => {
    const here = tab();
    const finish = () => {
      here.record('tour', 'guide_completed', NOW);
      here.tick('list', 'invite', true);
    };
    finish();
    here.reset();
    expect(tab().read()).toMatchObject({ flows: {} });
    expect(tab().items('list')).toEqual({});

    here.identify('lina');
    finish();
    here.identify('sam');
    expect(tab().read().flows).toEqual({});
    expect(tab().items('list')).toEqual({});
  });

  it('do not bring back a guide that the server forgot', () => {
    const here = tab();
    here.identify('lina');
    here.record('tour', 'guide_completed', Date.now() - 120_000);
    here.tick('tour', 'invite', true);
    const event = { id: 'e', at: 0, release: 1, type: 'guide_completed', flowId: 'tour' } as const;
    here.sent([{ person: { type: 'known', id: 'lina' }, event }], true);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
    here.merge('lina', [], new Set(), {}, Date.now());
    expect(tab().read().flows).toEqual({});
    expect(tab().items('tour')).toEqual({});
  });
});
