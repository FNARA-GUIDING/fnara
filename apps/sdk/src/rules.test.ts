/** The rules of a release at work in the core, with a clock the tests move. `targeting.test.ts` covers each rule. */
import type { ElementTarget, Flow, FrequencyLimits, Release, Targeting } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCore, type Core } from './core.js';
import { findElement, waitForElement } from './finder.js';
import type { Player, PlayerContext } from './players.js';
import { chooseFlows } from './targeting.js';
import { fakeFetch } from './testing/fake-fetch.js';

const { pushState, replaceState } = history;
const HOUR = 3_600_000;
const target = (value: string): ElementTarget => ({ selectors: [{ kind: 'css', value }], grade: 'stable' });

/** Contexts of the guides that came up, by flow id. */
let contexts: Record<string, PlayerContext>;
let shown: string[];
let flows: Flow[];
let frequency: FrequencyLimits;
let undo: (() => void)[];
const find = vi.fn(findElement);
const player: Player = (flow, context) => {
  shown.push(flow.id);
  contexts[flow.id] = context;
  context.emit({ type: 'guide_shown' });
  return { stop: () => {} };
};
const loadPlayer = vi.fn(async (): Promise<Player | undefined> => player);

function guide(id: string, targeting: Partial<Targeting> = {}): Flow {
  const news = (fixture as Release).flows.find((f) => f.type === 'announcement')!;
  const base: Targeting = {
    pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'always', delaySeconds: 0, priority: 50,
  };
  return { ...news, id, targeting: { ...base, ...targeting } } as Flow;
}

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const go = async (path: string) => {
  history.pushState(null, '', path);
  await wait();
};
function end(id: string, how: 'guide_dismissed' | 'guide_completed'): void {
  contexts[id]!.emit({ type: how });
  contexts[id]!.ended();
}
/** A full page load: nothing but the storage is left. */
async function load(): Promise<Core> {
  leave();
  const { fetch } = fakeFetch({ '/pointer.json': { release: 1, url: '/release.json' }, '/release.json': { ...fixture, frequency, flows } });
  vi.stubGlobal('fetch', fetch);
  localStorage.removeItem('fnara:demo:release');
  const core = createCore({ projectKey: 'demo', pointerUrl: '/pointer.json' }, { chooseFlows, loadPlayer, findElement: find, waitForElement });
  await wait();
  return core;
}
function leave(): void {
  Object.assign(history, { pushState, replaceState });
  for (const run of undo.splice(0)) run();
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-06-15T12:00:00Z') });
  localStorage.clear();
  history.replaceState(null, '', '/home');
  contexts = {};
  shown = [];
  flows = [];
  frequency = {};
  undo = [];
  // jsdom has no layout: everything is visible unless it is hidden here.
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.closest('[hidden]') ? [] : [{}]) as unknown as DOMRectList;
  });
  const add = globalThis.addEventListener;
  vi.spyOn(globalThis, 'addEventListener').mockImplementation((...args: Parameters<typeof add>) => {
    add(...args);
    undo.push(() => removeEventListener(...args));
  });
  const { observe } = MutationObserver.prototype;
  vi.spyOn(MutationObserver.prototype, 'observe').mockImplementation(function (this: MutationObserver, ...args) {
    observe.apply(this, args);
    undo.push(() => this.disconnect());
  });
});
afterEach(() => {
  leave();
  vi.restoreAllMocks();
  loadPlayer.mockImplementation(async () => player);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('who and where', () => {
  it('shows a guide once the page and the person fit', async () => {
    flows = [guide('a', { pages: [{ op: 'path_is', value: '/projects', join: 'and' }], people: { match: 'all', rules: [{ trait: 'plan', op: 'is', value: 'pro' }] } })];
    const core = await load();
    await go('/projects');
    expect(shown).toEqual([]);
    core.identify('u1', { plan: 'pro' });
    await wait();
    expect(shown).toEqual(['a']);
  });
});

describe('delay', () => {
  beforeEach(() => {
    flows = [guide('a', { delaySeconds: 5, pages: [{ op: 'path_is', value: '/home', join: 'and' }] })];
  });

  it('waits, and shows once', async () => {
    await load();
    await wait(4999);
    expect(shown).toEqual([]);
    await wait(1);
    expect(shown).toEqual(['a']);
  });

  it('shows nothing when the person left the page or signed out meanwhile', async () => {
    const core = await load();
    await go('/projects');
    await wait(5000);
    expect(shown).toEqual([]);
    await go('/home');
    core.reset();
    await wait(5000);
    expect(shown).toEqual([]);
    core.page();
    await wait(5000);
    expect(shown).toEqual(['a']);
  });

  it('starts again when the person comes back to the page', async () => {
    await load();
    await wait(2000);
    await go('/projects');
    await wait(2000);
    await go('/home');
    await wait(4999);
    expect(shown).toEqual([]);
    await wait(1);
    expect(shown).toEqual(['a']);
  });

  it('goes on over a page change when the guide fits the next page too', async () => {
    flows = [guide('a', { delaySeconds: 5 })];
    await load();
    await wait(2000);
    await go('/projects');
    await wait(3000);
    expect(shown).toEqual(['a']);
  });

  it('does not hold back a guide the person asks for', async () => {
    const core = await load();
    core.start('a');
    await wait();
    expect(shown).toEqual(['a']);
    await wait(5000);
    expect(shown).toEqual(['a']);
  });
});

describe('repeat', () => {
  it('remembers over a page load what was closed', async () => {
    flows = [guide('once', { repeat: 'once' }), guide('until', { repeat: 'until' }), guide('always')];
    await load();
    expect(shown).toEqual(['once', 'until', 'always']);
    for (const id of shown) end(id, 'guide_dismissed');
    shown = [];
    await load();
    expect(shown).toEqual(['always']);

    shown = [];
    await wait(HOUR);
    await load();
    expect(shown).toEqual(['until', 'always']);
    end('until', 'guide_completed');
    shown = [];
    await wait(HOUR);
    await load();
    expect(shown).toEqual(['always']);
  });

  it('keeps a guide closed for this visit when the person closes it after a long pause', async () => {
    flows = [guide('until', { repeat: 'until' })];
    await load();
    await wait(HOUR);
    end('until', 'guide_dismissed');
    await wait(1000);
    await go('/projects');
    expect(shown).toEqual(['until']);
    await wait(HOUR);
    await go('/home');
    expect(shown).toEqual(['until', 'until']);
  });

  it('does not bring back a closed guide when the person is identified on the same page', async () => {
    flows = [guide('a')];
    const core = await load();
    end('a', 'guide_dismissed');
    core.identify('u1');
    await wait();
    expect(shown).toEqual(['a']);
    await wait(1);
    await go('/projects');
    expect(shown).toEqual(['a', 'a']);
  });

  it('keeps finished guides finished at sign in, but not for the next person', async () => {
    flows = [guide('a', { repeat: 'once' })];
    const core = await load();
    end('a', 'guide_completed');
    core.identify('u1');
    await wait(1);
    await go('/projects');
    expect(shown).toEqual(['a']);

    const next = await load();
    next.identify('u2');
    await wait();
    expect(shown).toEqual(['a', 'a']);
  });

  it('forgets everything at reset, and ignores what a removed guide still says', async () => {
    flows = [guide('a', { repeat: 'once' })];
    const core = await load();
    core.reset();
    contexts.a!.emit({ type: 'guide_completed' });
    await go('/projects');
    expect(shown).toEqual(['a', 'a']);
    end('a', 'guide_completed');
    core.reset();
    await go('/home');
    expect(shown).toEqual(['a', 'a', 'a']);
  });

  it('works without storage', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    flows = [guide('a', { repeat: 'once' })];
    await load();
    end('a', 'guide_dismissed');
    await wait(1);
    await go('/projects');
    expect(shown).toEqual(['a']);
  });
});

describe('storage', () => {
  it('remembers what was closed when storage is full but holds older progress', async () => {
    flows = [guide('a', { repeat: 'once' })];
    await load();
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    end('a', 'guide_dismissed');
    await wait(1);
    await go('/projects');
    expect(shown).toEqual(['a']);

    // Once there is room again, it is stored.
    full.mockRestore();
    await go('/home');
    await load();
    expect(shown).toEqual(['a']);
  });

  it('does not hold the id of a known person as text', async () => {
    const core = await load();
    core.identify('someone@example.com');
    await wait();
    expect(localStorage.getItem('fnara:demo:progress')).toContain('owner');
    expect(JSON.stringify({ ...localStorage })).not.toContain('someone');
  });
});

describe('limits', () => {
  it('leave time between guides, and the highest priority goes first', async () => {
    frequency = { hoursBetween: 1 };
    flows = [guide('low', { priority: 1 }), guide('high', { priority: 9, repeat: 'once' })];
    await load();
    expect(shown).toEqual(['high']);
    end('high', 'guide_completed');
    await go('/projects');
    expect(shown).toEqual(['high']);
    await wait(HOUR);
    await go('/home');
    expect(shown).toEqual(['high', 'low']);
  });

  it('are checked again after the delay', async () => {
    frequency = { hoursBetween: 1 };
    flows = [guide('slow', { delaySeconds: 5 }), guide('asked', { trigger: { type: 'event', name: 'never' } })];
    const core = await load();
    core.start('asked');
    await wait(5000);
    expect(shown).toEqual(['asked']);
  });

  it('count a guide that was chosen but is not on the page yet', async () => {
    frequency = { maxPerDay: 1 };
    flows = [guide('slow', { delaySeconds: 5 }), guide('saved', { trigger: { type: 'event', name: 'saved' } })];
    const core = await load();
    core.track('saved');
    await wait(5000);
    expect(shown).toEqual(['slow']);
  });
});

describe('a guide that was left open and waits for its delay', () => {
  beforeEach(() => {
    frequency = { hoursBetween: 1 };
    const now = Date.now();
    const tour = { state: 'started', shownAt: now - 2 * HOUR };
    localStorage.setItem('fnara:demo:progress', JSON.stringify({ visitAt: now, seenAt: now, flows: { tour } }));
  });

  it('does not push out another guide that waits when the person is identified', async () => {
    flows = [guide('tour', { delaySeconds: 5 }), guide('b', { delaySeconds: 5 })];
    const core = await load();
    await wait(1000);
    core.identify('u1');
    await wait(5000);
    expect(shown).toEqual(['tour', 'b']);
  });

  it('does not hold back a guide that starts on an event', async () => {
    flows = [guide('tour', { delaySeconds: 5 }), guide('b', { trigger: { type: 'event', name: 'saved' } })];
    const core = await load();
    core.track('saved');
    await wait(5000);
    expect(shown).toEqual(['b', 'tour']);
  });
});

describe('a guide that waits, but no longer fits', () => {
  const on = (path: string) => [{ op: 'path_is' as const, value: path, join: 'and' as const }];

  it('does not hold back the guides of the next page during its delay', async () => {
    frequency = { hoursBetween: 1 };
    flows = [guide('slow', { delaySeconds: 5, pages: on('/home') }), guide('b', { pages: on('/projects') })];
    await load();
    await wait(1000);
    await go('/projects');
    expect(shown).toEqual(['b']);
    await wait(60_000);
    expect(shown).toEqual(['b']);
  });

  it('does not show on the next page when its file loads late, unless the person asked for it', async () => {
    const loaded: ((player: Player) => void)[] = [];
    loadPlayer.mockImplementation(() => new Promise((resolve) => loaded.push(resolve)));
    flows = [guide('a', { pages: on('/home') }), guide('asked', { pages: on('/home') })];
    const core = await load();
    core.start('asked');
    await wait();
    await go('/projects');
    for (const resolve of loaded) resolve(player);
    await wait();
    expect(shown).toEqual(['asked']);
  });

  it('makes room for the guides that fit once the person is known', async () => {
    frequency = { hoursBetween: 1 };
    flows = [
      guide('visitors', { delaySeconds: 5, people: { match: 'all', rules: [{ trait: 'plan', op: 'is_not_set' }] } }),
      guide('members', { people: { match: 'all', rules: [{ trait: 'plan', op: 'is_set' }] } }),
    ];
    const core = await load();
    core.identify('u1', { plan: 'pro' });
    await wait(5000);
    expect(shown).toEqual(['members']);
  });
});

describe('triggers', () => {
  it('starts on an event, not before', async () => {
    flows = [guide('a', { trigger: { type: 'event', name: 'saved' } })];
    const core = await load();
    core.track('opened');
    await wait();
    expect(shown).toEqual([]);
    core.track('saved');
    await wait();
    expect(shown).toEqual(['a']);
  });

  it('starts on a click in the element, even when the page stops the click', async () => {
    flows = [guide('a', { trigger: { type: 'click', element: target('#save') } })];
    document.body.innerHTML = '<button id="save"><b>Save</b></button><button id="other"></button>';
    document.querySelector('#save')!.addEventListener('click', (event) => event.stopPropagation());
    await load();
    document.querySelector<HTMLElement>('#other')!.click();
    await wait();
    expect(shown).toEqual([]);
    document.querySelector<HTMLElement>('#save b')!.click();
    await wait();
    expect(shown).toEqual(['a']);
  });

  it('starts when the element appears, once per page', async () => {
    flows = [guide('a', { trigger: { type: 'element', element: target('#late') } })];
    await load();
    document.body.innerHTML = '<p id="late" hidden></p>';
    await wait(200);
    expect(shown).toEqual([]);
    document.querySelector('#late')!.removeAttribute('hidden');
    await wait(200);
    expect(shown).toEqual(['a']);
    end('a', 'guide_dismissed');
    document.body.append('more');
    await wait(200);
    expect(shown).toEqual(['a']);
    await go('/projects');
    expect(shown).toEqual(['a', 'a']);
  });

  it('starts for an element that is already there', async () => {
    flows = [guide('a', { trigger: { type: 'element', element: target('#here') } })];
    document.body.innerHTML = '<p id="here"></p>';
    await load();
    expect(shown).toEqual(['a']);
  });

  it('does not try again and again when the guide cannot be shown', async () => {
    loadPlayer.mockResolvedValue(undefined);
    loadPlayer.mockClear();
    flows = [guide('a', { trigger: { type: 'element', element: target('p') } })];
    document.body.innerHTML = '<p></p>';
    await load();
    for (let i = 0; i < 3; i++) {
      document.body.append('more');
      await wait(200);
    }
    expect(loadPlayer).toHaveBeenCalledOnce();
  });

  it('looks for no element on a page where the guide cannot show', async () => {
    find.mockClear();
    flows = [guide('a', { trigger: { type: 'element', element: target('p') }, pages: [{ op: 'path_is', value: '/projects', join: 'and' }] })];
    document.body.innerHTML = '<p></p>';
    await load();
    document.body.append('more');
    await wait(200);
    expect(find).not.toHaveBeenCalled();
    await go('/projects');
    expect(shown).toEqual(['a']);
  });

  it('looks less often on a page where a look takes long', async () => {
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    find.mockImplementation((t) => {
      clock += 100;
      return findElement(t);
    });
    flows = [guide('a', { trigger: { type: 'element', element: target('#late') } })];
    await load();
    document.body.innerHTML = '<p id="late"></p>';
    await wait(499);
    expect(shown).toEqual([]);
    await wait(1);
    expect(shown).toEqual(['a']);
    find.mockImplementation(findElement);
  });

  it('starts for an element that two selectors describe, but not when it is there twice', async () => {
    const element: ElementTarget = { selectors: [{ kind: 'testid', value: 'gone' }, { kind: 'role', value: 'button', name: 'Save' }], grade: 'stable' };
    flows = [guide('a', { trigger: { type: 'element', element } })];
    document.body.innerHTML = '<button>Save</button><button>Save</button>';
    await load();
    expect(shown).toEqual([]);
    document.querySelector('button')!.remove();
    await wait(200);
    expect(shown).toEqual(['a']);
  });

  it('watches the page only for flows that need it', async () => {
    flows = [guide('a')];
    await load();
    expect(MutationObserver.prototype.observe).not.toHaveBeenCalled();
    expect(vi.mocked(addEventListener).mock.calls.map(([type]) => type)).not.toContain('click');
  });
});
