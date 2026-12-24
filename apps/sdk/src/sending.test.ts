/** Events, `identify` and progress at work in the core, against a fake API, with a clock the tests move. */
import type { FlowProgress, Release } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCore, type Core } from './core.js';
import { findElement, waitForElement } from './finder.js';
import type { Player, PlayerContext } from './players.js';
import { mergeFlows } from './progress-merge.js';
import { chooseFlows } from './targeting.js';

const API = 'https://api.example.com';
const TOUR = 'welcome-tour';
const EMAIL = 'ada@example.com';
const HASH = 'ab'.repeat(32);
const { pushState, replaceState } = history;
const PROGRESS = 'fnara:demo:progress';

interface Request {
  path: 'events' | 'identify';
  body: { projectKey: string; person: { type: string; id: string; hash?: string }; events: { type: string; name?: string }[]; anonymousId?: string; traits?: object };
  init: RequestInit;
  at: number;
}

let requests: Request[];
let beacons: Pick<Request, 'path' | 'body'>[];
/** How the API answers. A number is a status, `offline` a network error, `silent` no answer at all. */
let answer: (request: Request) => number | 'offline' | 'silent' | object;
let flows: Release['flows'];
let shown: string[];
let contexts: Record<string, PlayerContext>;
const undo: (() => void)[] = [];
let visibility: 'visible' | 'hidden';

const player: Player = (flow, context) => {
  shown.push(flow.id);
  contexts[flow.id] = context;
  context.emit({ type: 'guide_shown' });
  return { stop: () => {} };
};

const ok = ({ path, body }: Request) => (path === 'events' ? { accepted: body.events.length, refused: 0 } : { progress: [] });

async function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (url === '/pointer.json') return Response.json({ release: 12, url: '/release.json' });
  if (url === '/release.json') return Response.json({ ...fixture, flows });
  const request: Request = { path: url.slice(`${API}/sdk/`.length) as Request['path'], body: JSON.parse(init.body as string), init, at: Date.now() };
  requests.push(request);
  const result = answer(request);
  if (result === 'offline') throw new TypeError('offline');
  if (result === 'silent') return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
  return typeof result === 'number' ? new Response('{}', { status: result }) : Response.json(result);
}

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const sent = (path: Request['path']) => requests.filter((request) => request.path === path);
const names = (from: Pick<Request, 'body'>[]) => from.flatMap(({ body }) => body.events.map((event) => event.name ?? event.type));
const stored = () => Object.keys(localStorage).filter((key) => key.startsWith('fnara:demo:event:'));
const progressOf = (id = TOUR) => JSON.parse(localStorage.getItem(PROGRESS) ?? '{}').flows?.[id]?.state as string | undefined;

/** A full page load: nothing but the storage is left. */
async function load({ apiUrl = API, settle = true }: { apiUrl?: string | undefined; settle?: boolean } = {}): Promise<Core> {
  leave();
  // The page before is gone, with its timers.
  // Clearing them also turns the clock back.
  const now = Date.now();
  vi.clearAllTimers();
  vi.setSystemTime(now);
  await vi.advanceTimersByTimeAsync(1);
  const core = createCore(
    { projectKey: 'demo', pointerUrl: '/pointer.json', ...(apiUrl && { apiUrl }) },
    { chooseFlows, loadPlayer: async () => player, findElement, waitForElement },
  );
  if (settle) await wait();
  return core;
}
function leave(): void {
  Object.assign(history, { pushState, replaceState });
  for (const run of undo.splice(0)) run();
}
function hide(): void {
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
}
const progressEntry = (flowId: string, state: FlowProgress['state']): FlowProgress => ({ flowId, state, stepId: null, completedItems: [], timesShown: 1, lastShownAt: Date.now() });
function finish(id = TOUR): void {
  contexts[id]!.emit({ type: 'guide_completed' });
  contexts[id]!.ended();
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-06-15T12:00:00Z') });
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/home');
  requests = [];
  beacons = [];
  answer = ok;
  shown = [];
  contexts = {};
  const tour = (fixture as Release).flows.find((flow) => flow.id === TOUR)!;
  const targeting = { pages: [], people: { match: 'all' as const, rules: [] }, repeat: 'once' as const, delaySeconds: 0, priority: 50 };
  flows = [{ ...tour, targeting: { ...targeting, trigger: { type: 'event', name: 'go' } } }];
  visibility = 'visible';
  vi.stubGlobal('fetch', fakeFetch);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  Object.defineProperty(navigator, 'sendBeacon', {
    configurable: true,
    value: (url: string, body: string) => {
      expect(typeof body).toBe('string');
      beacons.push({ path: url.slice(`${API}/sdk/`.length) as Request['path'], body: JSON.parse(body) });
      return true;
    },
  });
  for (const target of [globalThis, document] as EventTarget[]) {
    const add = target.addEventListener;
    vi.spyOn(target, 'addEventListener').mockImplementation((...args: Parameters<typeof add>) => {
      add.apply(target, args);
      undo.push(() => target.removeEventListener(args[0], args[1], args[2]));
    });
  }
});
afterEach(() => {
  leave();
  vi.clearAllTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('events', () => {
  it('go in one batch after 5 seconds, as plain text without cookies', async () => {
    const core = await load();
    core.track('one');
    core.track('two');
    await wait(4999);
    expect(requests).toEqual([]);
    await wait(1);
    expect(names(sent('events'))).toEqual(['one', 'two']);
    const [{ body, init }] = sent('events') as [Request];
    expect(body.projectKey).toBe('demo');
    expect(body.person.type).toBe('anonymous');
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(init.headers).toBeUndefined();
    expect(core.events.entries).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it('go at once when 50 wait, never more in a batch, and a batch holds one person', async () => {
    const core = await load();
    for (let i = 0; i < 60; i++) core.track(`a${i}`);
    await wait(1);
    expect(sent('events')[0]!.body.events).toHaveLength(50);
    core.identify('u1');
    core.track('known');
    await wait(5000);
    expect(sent('events').map(({ body }) => [body.person.type, body.events.length])).toEqual([['anonymous', 50], ['anonymous', 10], ['known', 1]]);
  });

  it('wait for the release, so that none goes with release 0', async () => {
    const core = await load({ settle: false });
    core.track('early');
    await wait(5000);
    expect(sent('events')[0]!.body.events[0]).toMatchObject({ name: 'early', release: 12 });
  });

  it('are neither sent nor stored without `apiUrl`', async () => {
    const core = await load({ apiUrl: '' });
    core.identify(EMAIL);
    core.track('one');
    hide();
    await wait(60_000);
    expect([requests, beacons, stored()]).toEqual([[], [], []]);
  });

  it.each<[string, number | 'offline']>([['a network error', 'offline'], ['429', 429], ['500', 500]])('are tried again later and later after %s', async (_, failure) => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    answer = () => failure;
    const core = await load();
    core.track('one');
    await wait(20 * 60_000);
    const gaps = sent('events').map(({ at }, i, all) => (i ? (at - all[i - 1]!.at) / 1000 : 0));
    expect(gaps.slice(1, 9)).toEqual([5, 10, 20, 40, 80, 160, 300, 300]);
    answer = ok;
    await wait(5 * 60_000);
    expect(core.events.entries).toEqual([]);
  });

  it('are not hammered when many more come while the API is down', async () => {
    answer = () => 503;
    const core = await load();
    core.track('one');
    await wait(5000);
    for (let i = 0; i < 80; i++) core.track(`${i}`);
    await wait(100);
    expect(requests).toHaveLength(1);
  });

  it('give up on a request after 10 seconds', async () => {
    answer = () => 'silent';
    const core = await load();
    core.track('one');
    await wait(5000);
    const { signal } = sent('events')[0]!.init;
    await wait(9999);
    expect(signal!.aborted).toBe(false);
    await wait(1);
    expect(signal!.aborted).toBe(true);
    await wait(5000);
    expect(sent('events')).toHaveLength(2);
  });

  it('of a batch that the API calls invalid are dropped, and the next ones go', async () => {
    answer = (request) => (names([request]).includes('a0') ? 400 : ok(request));
    const core = await load();
    for (let i = 0; i < 51; i++) core.track(`a${i}`);
    await wait(10_000);
    expect(sent('events').map(({ body }) => body.events.length)).toEqual([50, 1]);
    expect(core.events.entries).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it.each([401, 403])('stay, and nothing more is asked from this page, after %i', async (status) => {
    answer = () => status;
    const core = await load();
    core.track('one');
    await wait(5000);
    core.track('two');
    core.identify('u1');
    hide();
    await wait(60 * 60_000);
    expect(requests).toHaveLength(1);
    expect(beacons).toEqual([]);
    expect(stored()).toHaveLength(2);
  });

  it('are at most 500, and no older than 7 days', async () => {
    answer = () => 'offline';
    const core = await load();
    for (let i = 0; i < 501; i++) core.track(`${i}`);
    expect(stored()).toHaveLength(500);
    vi.setSystemTime(Date.now() + 7 * 24 * 3_600_000 + 1);
    const next = await load();
    expect(next.events.entries).toEqual([]);
    expect(stored()).toEqual([]);
  });
});

describe('over a page load', () => {
  it('unsent events of an anonymous person go at once', async () => {
    answer = () => 'offline';
    const core = await load();
    core.track('one');
    await wait(5000);
    answer = ok;
    requests = [];
    await load();
    await wait();
    expect(names(sent('events'))).toEqual(['one']);
  });

  it('nothing is lost when two tabs write', async () => {
    answer = () => 'offline';
    const first = await load();
    // The second tab: the first one stays as it is.
    undo.splice(0);
    const second = createCore({ projectKey: 'demo', pointerUrl: '/pointer.json', apiUrl: API });
    first.track('first');
    second.track('second');
    first.track('third');
    answer = ok;
    requests = [];
    await load();
    await wait(10_000);
    // The tabs made their anonymous ids apart, so they are two batches.
    expect([...new Set(names(sent('events')))].sort()).toEqual(['first', 'second', 'third']);
  });

  it('the id and the hash of a known person are never stored', async () => {
    answer = () => 'offline';
    const core = await load();
    core.track('before');
    core.identify(EMAIL, { plan: 'pro-secret' }, { hash: HASH });
    core.track('after');
    core.start(TOUR);
    await wait(30_000);
    hide();
    const everything = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(stored().length).toBeGreaterThan(2);
    for (const secret of [EMAIL, 'ada@', HASH, 'pro-secret']) expect(everything).not.toContain(secret);
  });

  it('events of a known person are sent only once the same person is identified again', async () => {
    answer = () => 'offline';
    const core = await load();
    core.identify(EMAIL);
    core.track('mine');
    await wait(1000);
    answer = ok;
    requests = [];
    const other = await load();
    other.identify('someone-else');
    await wait(10_000);
    expect(sent('events')).toEqual([]);
    const same = await load();
    same.identify(EMAIL);
    await wait(10_000);
    expect(sent('events').map(({ body }) => [body.person.id, names([{ body }])])).toEqual([[EMAIL, ['mine']]]);
  });
});

describe('leaving', () => {
  it('sends what waits with a beacon, and keeps no copy when the API was just there', async () => {
    const core = await load();
    core.track('one');
    await wait(5000);
    core.track('two');
    hide();
    dispatchEvent(new PageTransitionEvent('pagehide'));
    expect(beacons.map(({ path }) => path)).toEqual(['events']);
    expect(names(beacons)).toEqual(['two']);
    expect(stored()).toEqual([]);
  });

  it('keeps a copy when the API is not known to be there, and beacons it once', async () => {
    const core = await load();
    core.track('one');
    hide();
    dispatchEvent(new PageTransitionEvent('pagehide'));
    expect(names(beacons)).toEqual(['one']);
    expect(stored()).toHaveLength(1);
    await load();
    await wait();
    expect(names(sent('events'))).toEqual(['one']);
    expect(stored()).toEqual([]);
  });

  it('keeps a copy after a failure, even shortly after a success', async () => {
    const core = await load();
    core.track('one');
    await wait(5000);
    answer = () => 'offline';
    core.track('two');
    await wait(5000);
    hide();
    expect(stored()).toHaveLength(1);
  });

  it('also sends what still waits for `identify`', async () => {
    answer = () => 'silent';
    const core = await load();
    core.identify('u1');
    core.track('one');
    hide();
    expect(beacons.map(({ body }) => [body.person.id, names([{ body }])])).toEqual([['u1', ['one']]]);
  });
});

describe('identify', () => {
  it('sends who the person is, with the anonymous id and the traits, once in a visit', async () => {
    const core = await load();
    core.track('before');
    await wait(5000);
    const anonymousId = sent('events')[0]!.body.person.id;
    core.identify('u1', { plan: 'pro' }, { hash: HASH });
    core.identify('u1', { plan: 'pro' });
    await wait();
    expect(sent('identify').map(({ body }) => body)).toEqual([
      { projectKey: 'demo', person: { type: 'known', id: 'u1', hash: HASH }, anonymousId, traits: { plan: 'pro' } },
    ]);
    await wait(60_000);
    const next = await load();
    next.identify('u1');
    next.identify('u1', { plan: 'pro' });
    await wait(1000);
    expect(sent('identify')).toHaveLength(1);
  });

  it.each<[string, (core: Core) => void, number]>([
    ['the same again', (core) => void core.identify('u1', { plan: 'pro' }), 0],
    ['other traits', (core) => void core.identify('u1', { plan: 'free' }), 1],
    ['another person', (core) => void core.identify('u2'), 1],
  ])('asks again on the next page for %s: %#', async (_, identify, times) => {
    (await load()).identify('u1', { plan: 'pro' });
    await wait(1000);
    requests = [];
    identify(await load());
    await wait(1000);
    expect(sent('identify')).toHaveLength(times);
  });

  it('asks again in the next visit', async () => {
    (await load()).identify('u1');
    await wait(31 * 60_000);
    requests = [];
    (await load()).identify('u1');
    await wait();
    expect(sent('identify')).toHaveLength(1);
  });

  it('is tried again with back-off, and does not lose the anonymous id over a reload', async () => {
    answer = () => 'offline';
    const core = await load();
    core.track('before');
    core.identify('u1');
    await wait(60_000);
    expect(sent('identify').length).toBeGreaterThan(2);
    expect(sent('identify').length).toBeLessThan(8);
    const { anonymousId } = sent('identify')[0]!.body;
    expect(anonymousId).toBeDefined();
    answer = ok;
    requests = [];
    const next = await load();
    next.identify('u1');
    await wait();
    expect(sent('identify')[0]!.body.anonymousId).toBe(anonymousId);
  });

  it('merges one anonymous id after the other', async () => {
    answer = () => 'offline';
    const core = await load();
    core.track('first page');
    core.identify('u1');
    await wait();
    const next = await load();
    next.track('second page, before identify');
    answer = ok;
    requests = [];
    next.identify('u1');
    await wait(100);
    expect(new Set(sent('identify').map(({ body }) => body.anonymousId)).size).toBe(2);
  });

  it('goes first: events of the known person wait for it, unless it keeps failing', async () => {
    answer = (request) => (request.path === 'identify' ? 500 : ok(request));
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const core = await load();
    core.track('anonymous');
    core.identify('u1');
    core.track('known');
    await wait(5100);
    expect(names(sent('events'))).toEqual(['anonymous']);
    await wait(20_000);
    expect(names(sent('events'))).toEqual(['anonymous', 'known']);
  });

  it('does not loop when the signature is missing', async () => {
    answer = () => 403;
    const core = await load();
    core.identify('u1');
    core.track('one');
    core.identify('u1', { plan: 'pro' });
    await wait(60 * 60_000);
    expect(requests).toHaveLength(1);
  });

  it.each([
    ['fails', 'offline' as const, 0],
    ['does not answer', 'silent' as const, 1000],
  ])('holds guides for at most a second when it %s', async (_, failure, ms) => {
    flows[0]!.targeting.trigger = { type: 'page_load' };
    answer = () => failure;
    const core = await load({ settle: false });
    core.identify('u1');
    if (ms) {
      await wait(ms - 1);
      expect(shown).toEqual([]);
    }
    await wait(1);
    expect(shown).toEqual([TOUR]);
  });

  it('gives the progress before the first guides are chosen, and later pages do not wait', async () => {
    flows[0]!.targeting.trigger = { type: 'page_load' };
    answer = (request) => (request.path === 'identify' ? { progress: [progressEntry(TOUR, 'completed')] } : ok(request));
    (await load({ settle: false })).identify('u1');
    await wait(2000);
    expect(shown).toEqual([]);
    expect(progressOf()).toBe('completed');

    localStorage.removeItem('fnara:demo:release');
    answer = () => 'silent';
    vi.setSystemTime(Date.now() + 3_600_000);
    flows[0]!.targeting.repeat = 'always';
    (await load({ settle: false })).identify('u1');
    await wait(1);
    expect(shown).toEqual([TOUR]);
  });
});

describe('a reset in the dashboard', () => {
  /** Signs in, finishes the tour and lets everything arrive. Then comes back in the next visit. */
  async function finishAndComeBack(progress: FlowProgress[], after: number = 31 * 60_000): Promise<Core> {
    const core = await load();
    core.identify('u1');
    await wait();
    core.start(TOUR);
    await wait();
    finish();
    await wait(5000);
    await wait(after);
    answer = (request) => (request.path === 'identify' ? { progress } : ok(request));
    const next = await load();
    next.identify('u1');
    await wait(100);
    return next;
  }

  it('is followed: what the server forgot is forgotten here', async () => {
    await finishAndComeBack([]);
    expect(progressOf()).toBeUndefined();
  });

  it('is not mistaken for events that the server has not stored yet', async () => {
    const core = await load();
    core.identify('u1');
    await wait();
    core.start(TOUR);
    await wait();
    finish();
    await wait(5000);
    const next = await load();
    next.identify('u1', { plan: 'pro' });
    await wait(100);
    expect(sent('identify')).toHaveLength(2);
    expect(progressOf()).toBe('completed');
  });

  it('does not forget what has not left the browser', async () => {
    const core = await load();
    core.identify('u1');
    await wait();
    core.start(TOUR);
    await wait();
    await wait(5000);
    answer = (request) => (request.path === 'events' ? 500 : ok(request));
    finish();
    await wait(31 * 60_000);
    const next = await load();
    next.identify('u1');
    await wait(100);
    expect(progressOf()).toBe('completed');
  });
});

describe('merging progress', () => {
  const at = Date.now();
  const server = (state: FlowProgress['state']): FlowProgress[] => [{ flowId: 'a', state, stepId: null, completedItems: [], timesShown: 1, lastShownAt: at }];

  it.each<[FlowProgress['state'], FlowProgress['state'], FlowProgress['state']]>([
    ['started', 'completed', 'completed'],
    ['completed', 'started', 'completed'],
    ['dismissed', 'started', 'dismissed'],
    ['dismissed', 'completed', 'completed'],
  ])('keeps the furthest state: here %s, there %s', (here, there, expected) => {
    expect(mergeFlows({ a: { state: here, shownAt: at } }, server(there), new Set(), at).a!.state).toBe(expected);
  });

  it('lets the server rule once it had the entry and nothing is on the way', () => {
    const local = { a: { state: 'completed' as const, shownAt: 1, endedAt: 2, synced: true } };
    expect(mergeFlows(local, server('started'), new Set(), at).a).toEqual({ state: 'started', shownAt: at, synced: true });
    expect(mergeFlows(local, [], new Set(), at)).toEqual({});
    expect(mergeFlows(local, [], new Set(['a']), at)).toEqual(local);
    expect(mergeFlows({ a: { ...local.a, sentAt: at - 59_000 } }, [], new Set(), at)).toHaveProperty('a');
    expect(mergeFlows({ a: { ...local.a, sentAt: at - 61_000 } }, [], new Set(), at)).toEqual({});
  });

  it('keeps what the server never had', () => {
    expect(mergeFlows({ a: { state: 'completed', shownAt: 1 } }, [], new Set(), at)).toHaveProperty('a');
  });
});
