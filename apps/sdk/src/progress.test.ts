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

  it('never give a person what another one did, also after an old copy without a name', () => {
    const here = tab();
    here.visit(NOW);
    otherTabWrites(() => {
      here.identify('lina');
      here.record('tour', 'guide_completed', NOW);
      here.tick('list', 'invite', true);
    });
    // Nobody is named in what is stored now.
    expect(tab().read().flows).toEqual({});
    tab().identify('sam');
    expect(tab().read().flows).toEqual({});
    expect(tab().items('list')).toEqual({});
    expect(storage.keys(`${KEY}:`)).toEqual([]);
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
