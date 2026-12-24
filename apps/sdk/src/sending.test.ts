/** Events, `identify` and progress at work in the core, against a fake API, with a clock the tests move. */
import type { FlowProgress, Release } from '@fnara/contracts';
// Tests only: what is sent is checked against what the API accepts.
import { eventBatchSchema, identifyRequestSchema } from '@fnara/contracts/schemas';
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
let answer: (request: Request) => number | 'offline' | 'silent' | object | Promise<object>;
/** Requests and beacons that the API would refuse. */
let invalid: unknown[];
let flows: Release['flows'];
let shown: string[];
let contexts: Record<string, PlayerContext>;
const undo: (() => void)[] = [];
let visibility: 'visible' | 'hidden';
/** Goes up with each page load. */
let pageNo = 0;
/** The requests that may outlive their page. */
let leavings: RequestInit[];

const player: Player = (flow, context) => {
  shown.push(flow.id);
  contexts[flow.id] = context;
  context.emit({ type: 'guide_shown' });
  return { stop: () => {} };
};

function check(path: string, body: unknown): void {
  const result = (path === 'events' ? eventBatchSchema : identifyRequestSchema).safeParse(body);
  if (!result.success) invalid.push(result.error.issues);
}

const ok = ({ path, body }: Request) => (path === 'events' ? { accepted: body.events.length, refused: 0 } : { progress: [] });

async function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (url === '/pointer.json') return Response.json({ release: 12, url: '/release.json' });
  if (url === '/release.json') return Response.json({ ...fixture, flows });
  const request: Request = { path: url.slice(`${API}/sdk/`.length) as Request['path'], body: JSON.parse(init.body as string), init, at: Date.now() };
  check(request.path, request.body);
  const page = pageNo;
  if (init.keepalive) {
    // What a page sends as it goes. It hears an answer only if it is still there.
    beacons.push({ path: request.path, body: request.body });
    leavings.push(init);
    await Promise.resolve();
    if (page !== pageNo) return new Promise(() => {});
  } else requests.push(request);
  const result = await answer(request);
  if (result === 'offline') throw new TypeError('offline');
  if (result === 'silent') return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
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
  pageNo++;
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
  leavings = [];
  invalid = [];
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
      check(beacons.at(-1)!.path, beacons.at(-1)!.body);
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
  expect(invalid).toEqual([]);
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
  it('sends what waits with a beacon, and keeps no copy once the API answers', async () => {
    const core = await load();
    core.track('one');
    await wait(5000);
    core.track('two');
    hide();
    dispatchEvent(new PageTransitionEvent('pagehide'));
    expect(beacons.map(({ path }) => path)).toEqual(['events']);
    expect(names(beacons)).toEqual(['two']);
    await wait();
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
    expect(mergeFlows({ a: { state: here, shownAt: at } }, server(there), new Set(), at).flows.a!.state).toBe(expected);
  });

  it('lets the server rule once it had the entry and nothing is on the way', () => {
    const local = { a: { state: 'completed' as const, shownAt: 1, endedAt: 2, synced: true } };
    expect(mergeFlows(local, server('started'), new Set(), at).flows.a).toEqual({ state: 'started', shownAt: at, synced: true });
    expect(mergeFlows(local, [], new Set(), at).flows).toEqual({});
    expect(mergeFlows(local, [], new Set(['a']), at).flows).toEqual(local);
    expect(mergeFlows({ a: { ...local.a, sentAt: at - 59_000 } }, [], new Set(), at).flows).toHaveProperty('a');
    expect(mergeFlows({ a: { ...local.a, sentAt: at - 61_000 } }, [], new Set(), at).flows).toEqual({});
  });

  it('keeps what the server never had', () => {
    expect(mergeFlows({ a: { state: 'completed', shownAt: 1 } }, [], new Set(), at).flows).toHaveProperty('a');
  });
});

const HOUR = 3_600_000;
const MINUTE = 60_000;

describe('a last beacon', () => {
  async function lastWords(before: (core: Core) => Promise<void>): Promise<void> {
    const core = await load();
    core.track('one');
    await wait(5000);
    await before(core);
    core.track('last');
    hide();
    expect(names(beacons)).toContain('last');
  }

  it('keeps a copy an hour after the last answer', async () => {
    await lastWords(async () => {
      await wait(HOUR);
      answer = () => 'offline';
    });
    expect(stored()).toHaveLength(1);
  });

  it('keeps a copy when the browser is offline', async () => {
    await lastWords(async () => void vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false));
    expect(stored()).toHaveLength(1);
  });

  it('keeps a copy while a request is under way', async () => {
    await lastWords(async (core) => {
      answer = () => 'silent';
      core.track('under way');
      await wait(5000);
    });
    expect(stored()).toHaveLength(2);
  });
});

describe('a finished tour that the server did not confirm', () => {
  const started = () => [progressEntry(TOUR, 'started')];

  async function finishAfterStart(how: () => void | Promise<void>): Promise<void> {
    const core = await load();
    core.identify('u1');
    await wait();
    core.start(TOUR);
    await wait(5000);
    finish();
    await how();
    await wait(HOUR);
    answer = (request) => (request.path === 'identify' ? { progress: started() } : ok(request));
    const next = await load();
    next.identify('u1');
    await wait(100);
  }

  it('stays finished when the completion went by beacon only', async () => {
    await finishAfterStart(() => {
      answer = () => 'silent';
      hide();
      visibility = 'visible';
    });
    expect(progressOf()).toBe('completed');
  });

  it('stays finished when the completion was refused', async () => {
    await finishAfterStart(async () => {
      answer = (request) => ({ accepted: 0, refused: request.body.events.length });
      await wait(5000);
    });
    expect(progressOf()).toBe('completed');
  });
});

describe('what the API would refuse', () => {
  it('of the traits is cut or left out, and the rest arrives', async () => {
    const core = await load();
    const many = Object.fromEntries(Array.from({ length: 110 }, (_, i) => [`t${i}`, i]));
    core.identify('u1', { long: 'x'.repeat(1001), ['n'.repeat(101)]: 1, ' ': 2, ...JSON.parse('{"__proto__": 3}') });
    core.identify('u1', many);
    await wait();
    const traits = sent('identify')[0]!.body.traits as Record<string, unknown>;
    expect(Object.keys(traits)).toHaveLength(100);
    expect(traits.long).toBe('x'.repeat(1000));
    expect(traits.t0).toBe(0);
  });

  it('of the traits that would be too big for one request is left out', async () => {
    const core = await load();
    core.identify('u1', Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`t${i}`, 'é'.repeat(1000)])));
    await wait();
    const { body, init } = sent('identify')[0]!;
    expect(Object.keys(body.traits!).length).toBeGreaterThan(20);
    expect(new TextEncoder().encode(init.body as string).length).toBeLessThan(100_000);
  });

  it('as a hash is not sent, with events, beacons or identify', async () => {
    const core = await load();
    core.identify('u1', {}, { hash: 'not-a-hash' });
    core.track('one');
    await wait(5000);
    core.track('two');
    hide();
    expect([...requests, ...beacons].map(({ body }) => body.person.hash)).toEqual([undefined, undefined, undefined]);
    expect(beacons).toHaveLength(1);
  });

  it('as a hash says nothing about a trait with that name', async () => {
    const core = await load();
    core.identify('u1', { hash: 'blue' }, { hash: HASH });
    await wait();
    expect(sent('identify')[0]!.body).toMatchObject({ person: { hash: HASH }, traits: { hash: 'blue' } });
  });
});

describe('a slow API', () => {
  beforeEach(() => {
    flows[0]!.targeting.trigger = { type: 'page_load' };
    flows[0]!.targeting.repeat = 'always';
  });

  async function identifyOnNextPage(): Promise<void> {
    localStorage.removeItem('fnara:demo:release');
    shown = [];
    (await load({ settle: false })).identify('u1');
    await wait(1);
  }

  it.each([
    ['does not answer', 'silent' as const],
    ['is away', 'offline' as const],
  ])('that %s holds up one page, not the next ones for some minutes', async (_, failure) => {
    answer = () => failure;
    await identifyOnNextPage();
    await wait(1000);
    await identifyOnNextPage();
    expect(shown).toEqual([TOUR]);
    answer = () => 'silent';
    vi.setSystemTime(Date.now() + 6 * MINUTE);
    await identifyOnNextPage();
    expect(shown).toEqual([]);
  });
});

describe('a late answer for the person before', () => {
  it('leaves the next person alone', async () => {
    let answerFirst: (body: object) => void = () => {};
    answer = (request) => {
      if (request.path === 'events') return ok(request);
      return request.body.person.id === 'first' ? new Promise((resolve) => (answerFirst = resolve)) : 'silent';
    };
    const core = await load();
    core.track('anonymous');
    core.identify('first');
    await wait();
    core.reset();
    core.track('anonymous again');
    core.identify('second');
    // Asked at once, while the first request still hangs.
    await wait(1);
    expect(sent('identify').map(({ body }) => body.person.id)).toEqual(['first', 'second']);
    const merge = localStorage.getItem('fnara:demo:merge');
    core.start(TOUR);
    core.track('go');
    answerFirst({ progress: [progressEntry(TOUR, 'completed')] });
    await wait(1);
    expect(localStorage.getItem('fnara:demo:merge')).toBe(merge);
    expect(sent('identify')).toHaveLength(2);
    expect(progressOf()).not.toBe('completed');
  });

  it('does not open the gate of the next person', async () => {
    flows[0]!.targeting.trigger = { type: 'page_load' };
    let answerFirst: (body: object) => void = () => {};
    answer = (request) => (request.body.person.id === 'first' ? new Promise((resolve) => (answerFirst = resolve)) : 'silent');
    const core = await load({ settle: false });
    core.identify('first');
    await wait(500);
    shown = [];
    core.reset();
    core.identify('second');
    await wait(1);
    answerFirst({ progress: [] });
    await wait(500);
    expect(shown).toEqual([]);
    await wait(600);
    expect(shown).toEqual([TOUR]);
  });
});

describe('a clock that was set back', () => {
  it('does not send every event in a request of its own', async () => {
    const core = await load();
    vi.setSystemTime(Date.now() - HOUR);
    for (let i = 0; i < 4; i++) {
      core.track(`${i}`);
      await wait(2000);
    }
    await wait(5000);
    expect(sent('events').map(({ body }) => body.events.length)).toEqual([3, 1]);
  });
});

describe('a missing signature', () => {
  it('does not silence the anonymous events after `reset`', async () => {
    answer = (request) => (request.body.person.type === 'known' ? 403 : ok(request));
    const core = await load();
    core.identify('u1');
    core.track('known');
    await wait(5000);
    core.reset();
    core.track('anonymous');
    await wait(5000);
    expect(names(sent('events'))).toEqual(['anonymous']);
    expect(sent('identify')).toHaveLength(1);
    expect(stored()).toHaveLength(1);
  });
});

describe('the traits', () => {
  it('are remembered as one fingerprint, without their names', async () => {
    (await load()).identify('u1', { plan: 'pro', seats: 3 });
    await wait();
    const { traits } = JSON.parse(localStorage.getItem(PROGRESS)!);
    expect(traits).toEqual(expect.any(String));
  });
});

describe('storage that', () => {
  const denied = () => {
    throw new DOMException('Denied', 'SecurityError');
  };

  it.each([
    ['is full', () => void vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied)],
    ['is blocked', () => void vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(denied)],
  ])('%s costs no events while the page is open', async (_, breakIt) => {
    breakIt();
    const core = await load();
    core.track('before');
    core.identify('u1');
    core.track('after');
    core.start(TOUR);
    await wait(100);
    finish();
    await wait(5000);
    expect(names(sent('events')).sort()).toEqual(['after', 'before', 'guide_completed', 'guide_shown']);
    expect(sent('identify')[0]!.body.anonymousId).toBeDefined();
    expect(core.events.entries).toEqual([]);
  });
});

describe('the lock of a guide', () => {
  const LOCK = 'fnara:demo:guide:welcome-tour';
  let held: Map<string, () => void>;
  let waiting: (() => void)[];
  let player_: () => Promise<Player | undefined>;

  /** As much of the Web Locks API as the SDK uses. */
  async function request(name: string, { ifAvailable, signal }: LockOptions, run: (lock: object | null) => unknown): Promise<void> {
    if (held.has(name)) {
      if (ifAvailable) return void (await run(null));
      await new Promise<void>((resolve, reject) => {
        waiting.push(resolve);
        signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    }
    let free: () => void = () => {};
    held.set(name, () => free());
    try {
      await Promise.race([run({ name }), new Promise<void>((resolve) => (free = resolve))]);
    } finally {
      held.delete(name);
      waiting.shift()?.();
    }
  }
  const oldPage = () => void request(LOCK, {}, () => new Promise(() => {}));
  const tourOnTheWay = () => sessionStorage.setItem('fnara:demo:tour', JSON.stringify({ flowId: TOUR, steps: ['hello'], isOpen: true, at: Date.now() }));

  async function open(): Promise<Core> {
    const core = createCore({ projectKey: 'demo', pointerUrl: '/pointer.json' }, { chooseFlows, loadPlayer: player_, findElement, waitForElement });
    await wait();
    return core;
  }

  beforeEach(() => {
    held = new Map();
    waiting = [];
    player_ = async () => player;
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  });
  afterEach(() => void delete (navigator as { locks?: unknown }).locks);

  it('is waited for by a tour that goes on, for 3 seconds', async () => {
    oldPage();
    tourOnTheWay();
    await open();
    await wait(2000);
    expect(shown).toEqual([]);
    held.get(LOCK)!();
    await wait(1);
    expect(shown).toEqual([TOUR]);
  });

  it('is given up on after 3 seconds', async () => {
    oldPage();
    tourOnTheWay();
    await open();
    await wait(3001);
    held.get(LOCK)!();
    await wait(1000);
    expect(shown).toEqual([]);
  });

  it.each<[string, () => Promise<Player | undefined>]>([
    ['the tour file does not load', async () => Promise.reject(new Error('Could not load'))],
    ['the player breaks', async () => () => {
      throw new Error('SDK bug');
    }],
  ])('is not held when %s', async (_, load_) => {
    player_ = load_;
    const core = await open();
    core.start(TOUR);
    await wait(1);
    expect(held.size).toBe(0);
  });
});

describe('a reset on the dashboard', () => {
  async function finishThenReset(how: () => unknown, between?: () => object): Promise<void> {
    const core = await load();
    core.identify('u1');
    await wait();
    core.start(TOUR);
    await wait(100);
    finish();
    await how();
    for (const progress of [between?.(), []]) {
      if (!progress) continue;
      await wait(HOUR);
      answer = (request) => (request.path === 'identify' ? { progress } : ok(request));
      (await load()).identify('u1');
      await wait(100);
    }
  }

  it('forgets a completion that the server took', async () => {
    await finishThenReset(() => wait(5000));
    expect(progressOf()).toBeUndefined();
  });

  it('forgets a completion by beacon that a later answer confirmed', async () => {
    await finishThenReset(
      () => {
        answer = () => 'silent';
        hide();
        visibility = 'visible';
      },
      () => [progressEntry(TOUR, 'completed')],
    );
    expect(progressOf()).toBeUndefined();
  });
});

describe('another person without `reset`', () => {
  it('is asked for at once, and does not get the late answer of the one before', async () => {
    let answerFirst: (body: object) => void = () => {};
    answer = (request) => (request.body.person.id === 'first' ? new Promise((resolve) => (answerFirst = resolve)) : 'silent');
    const core = await load();
    core.identify('first');
    await wait();
    core.identify('second');
    await wait(1);
    expect(sent('identify').map(({ body }) => body.person.id)).toEqual(['first', 'second']);
    answerFirst({ progress: [progressEntry(TOUR, 'completed')] });
    await wait(1);
    expect(progressOf()).toBeUndefined();
  });
});

describe('what a page sends as it goes', () => {
  it('goes by a fetch that outlives the page, and the copy stays until the API answers', async () => {
    const core = await load();
    core.track('one');
    await wait(5000);
    const beacon = vi.spyOn(navigator, 'sendBeacon');
    core.track('two');
    hide();
    expect(leavings).toEqual([expect.objectContaining({ method: 'POST', keepalive: true, credentials: 'omit', body: expect.any(String) })]);
    expect(beacon).not.toHaveBeenCalled();
    expect(stored()).toHaveLength(1);
    await wait();
    expect(stored()).toEqual([]);
  });

  it.each([
    ['refuses it', () => 403],
    ['is away', () => 'offline' as const],
  ])('stays stored when the API %s', async (_, failure) => {
    const core = await load();
    core.track('one');
    await wait(5000);
    answer = failure;
    core.track('two');
    hide();
    await wait();
    expect(stored()).toHaveLength(1);
  });

  it('is sent again by the next page when this one was gone before the answer', async () => {
    const core = await load();
    core.track('one');
    await wait(5000);
    core.track('two');
    hide();
    requests = [];
    await load();
    await wait();
    expect(names(sent('events'))).toEqual(['two']);
    expect(sent('events')[0]!.body.events).toEqual(beacons[0]!.body.events);
    expect(stored()).toEqual([]);
  });

  it('keeps its copy when the browser only has `sendBeacon`', async () => {
    vi.stubGlobal('Request', class {});
    const core = await load();
    core.track('one');
    await wait(5000);
    core.track('two');
    hide();
    await wait();
    expect(leavings).toEqual([]);
    expect(names(beacons)).toEqual(['two']);
    expect(stored()).toHaveLength(1);
  });

  it('stays within what the browser lets outlive a page', async () => {
    const core = await load();
    answer = () => 'silent';
    for (let i = 0; i < 500; i++) core.track(`${i}`.padEnd(100, 'x'));
    hide();
    const bytes = leavings.reduce((sum, { body }) => sum + new TextEncoder().encode(body as string).length, 0);
    expect(leavings.length).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(64_000);
    expect(stored()).toHaveLength(500);
  });
});

describe('several people without a good signature', () => {
  it.each([2, 3])('%i of them on one page cost a few requests, not an endless row', async (people) => {
    // Stops a row without end, so that the test ends.
    answer = () => (requests.length > 50 ? 'silent' : 403);
    const core = await load();
    for (let i = 0; i < people; i++) {
      core.identify(`u${i}`);
      core.track(`of ${i}`);
    }
    await wait(5 * MINUTE);
    expect(requests.length).toBeLessThanOrEqual(2 * people);
  });

  it('get through once their hash comes', async () => {
    answer = (request) => (request.body.person.hash ? ok(request) : 403);
    const core = await load();
    core.identify('u1');
    core.track('early');
    await wait(MINUTE);
    requests = [];
    core.identify('u1', {}, { hash: HASH });
    core.track('late');
    await wait(MINUTE);
    expect(sent('identify')).toHaveLength(1);
    expect(sent('events').map(({ body }) => [body.person.hash, names([{ body }])])).toEqual([[HASH, ['early', 'late']]]);
    expect(stored()).toEqual([]);
  });
});

describe('a completion that the server did not answer for', () => {
  const entry = () => JSON.parse(localStorage.getItem(PROGRESS)!).flows[TOUR];

  async function finishUnanswered(): Promise<void> {
    const core = await load();
    core.identify('u1');
    await wait();
    core.start(TOUR);
    await wait(5000);
    answer = () => 'silent';
    finish();
    hide();
    visibility = 'visible';
    await wait();
    answer = ok;
  }
  const nextPage = async () => {
    const core = await load();
    core.identify('u1');
    await wait(100);
  };

  it('is confirmed by the next page, which sends it again', async () => {
    await finishUnanswered();
    await nextPage();
    expect(entry().unconfirmed).toBeUndefined();
  });

  it('is asked about when its stored event is gone', async () => {
    await finishUnanswered();
    for (const key of stored()) localStorage.removeItem(key);
    requests = [];
    answer = () => ({ progress: [progressEntry(TOUR, 'completed')] });
    await nextPage();
    expect(sent('identify')).toHaveLength(1);
    expect(entry().unconfirmed).toBeUndefined();
  });

  it('is not asked about on every page for ever', async () => {
    await finishUnanswered();
    for (const key of stored()) localStorage.removeItem(key);
    requests = [];
    answer = () => ({ progress: [progressEntry(TOUR, 'started')] });
    for (let i = 0; i < 6; i++) await nextPage();
    expect(sent('identify')).toHaveLength(3);
    expect(progressOf()).toBe('completed');
  });
});

describe('a time later than now', () => {
  it('of the last answer counts as unknown', async () => {
    (await load()).identify('u1');
    await wait();
    requests = [];
    vi.setSystemTime(Date.now() - HOUR);
    (await load()).identify('u1');
    await wait();
    expect(sent('identify')).toHaveLength(1);
  });

  it('of the last answer lets guides wait again', async () => {
    flows[0]!.targeting.trigger = { type: 'page_load' };
    (await load()).identify('u1');
    await wait();
    vi.setSystemTime(Date.now() - HOUR);
    localStorage.removeItem('fnara:demo:release');
    answer = () => 'silent';
    shown = [];
    (await load({ settle: false })).identify('u1');
    await wait(500);
    expect(shown).toEqual([]);
  });

  it('of the last sending does not keep a reset from being followed', () => {
    const local = { [TOUR]: { state: 'completed' as const, shownAt: 1, synced: true, sentAt: Date.now() + HOUR } };
    expect(mergeFlows(local, [], new Set(), Date.now()).flows).toEqual({});
  });
});

describe('traits that a page gives in two calls', () => {
  async function page(first: object, second: object): Promise<number> {
    const before = sent('identify').length;
    const core = await load();
    core.identify('u1', first as Record<string, unknown>);
    await wait(100);
    core.identify('u1', second as Record<string, unknown>);
    await wait(100);
    return sent('identify').length - before;
  }

  it('are sent once, then only when a value changes, also back', async () => {
    await page({ plan: 'pro' }, { seats: 3 });
    expect(await page({ plan: 'pro' }, { seats: 3 })).toBe(0);
    expect(await page({ plan: 'free' }, { seats: 3 })).toBeGreaterThan(0);
    expect(await page({ plan: 'free' }, { seats: 3 })).toBe(0);
    expect(await page({ plan: 'pro' }, { seats: 3 })).toBeGreaterThan(0);
    expect(await page({ plan: 'pro' }, { seats: 4 })).toBeGreaterThan(0);
    await page({ plan: 'pro' }, { seats: 4 });
    expect(await page({ plan: 'pro' }, { seats: 4 })).toBe(0);
  });
});

describe('a tour that ended after its place was saved', () => {
  it('does not go on, and the place is forgotten', async () => {
    const at = Date.now();
    // As in a duplicated tab: its place is from before the other tab finished.
    sessionStorage.setItem('fnara:demo:tour', JSON.stringify({ flowId: TOUR, steps: ['hello'], isOpen: true, at }));
    localStorage.setItem(PROGRESS, JSON.stringify({ visitAt: at, seenAt: at, flows: { [TOUR]: { state: 'completed', shownAt: at, endedAt: at + 1 } } }));
    await load();
    await wait();
    expect(shown).toEqual([]);
    expect(sessionStorage.getItem('fnara:demo:tour')).toBeNull();
  });
});
