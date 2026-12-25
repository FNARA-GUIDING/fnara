import type { StudioGuide, StudioStart } from '@fnara/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBar, STUDIO_ROOT_ID } from './bar.js';
import { savedAt } from './draft.js';
import { createSession, type State } from './session.js';
import { purpose } from './texts.js';

const KEY = 'fnara:demo:studio';
const studioGuide = {
  guide: { name: 'Welcome tour', type: 'tour', draft: { content: { steps: [{ id: 'a' }, { id: 'b' }] } } },
  slot: { kind: 'step', stepId: 'b', field: 'reveal' },
  expiresInSeconds: 3600,
} as unknown as StudioGuide;

/** Each request takes the next answer: a status, or nothing for a network that fails. The last one stays. */
let answers: (number | undefined)[];
const requests: { path: string; body: Record<string, unknown>; init: RequestInit }[] = [];
const shown: State['name'][] = [];
const leave = vi.fn();

function open(more: Partial<StudioStart> = {}) {
  const session = createSession(
    { projectKey: 'demo', apiUrl: 'https://api.example.com/', token: 'abc', storageKey: KEY, ...more },
    (state) => shown.push(state.name),
    leave,
  );
  return session;
}

beforeEach(() => {
  vi.useFakeTimers();
  answers = [200];
  requests.length = shown.length = 0;
  leave.mockReset();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.example.com/sdk/studio/', '');
    requests.push({ path, body: JSON.parse(init.body as string), init });
    const status = answers.length > 1 ? answers.shift() : answers[0];
    if (status === undefined) throw new TypeError('Failed to fetch');
    if (path === 'end') return new Response(null, { status: status === 200 ? 204 : status });
    return Response.json(path === 'start' ? { session: 'secret', ...studioGuide } : studioGuide, { status });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  document.body.innerHTML = '';
});

const names = () => requests.map(({ path }) => path);

describe('session', () => {
  it('exchanges the token for a session, and keeps only the session', async () => {
    await open().open();
    expect(requests[0]).toMatchObject({ path: 'start', body: { projectKey: 'demo', token: 'abc' }, init: { method: 'POST', credentials: 'omit' } });
    expect(sessionStorage.getItem(KEY)).toBe('secret');
    expect(shown).toEqual(['connecting', 'active']);
  });

  it('keeps the running session when a new link does not work, also when the studio is closed', async () => {
    sessionStorage.setItem(KEY, 'older');
    answers = [401];
    const session = open();
    await session.open();
    expect(shown.at(-1)).toBe('bad_link');
    await session.close();
    expect(sessionStorage.getItem(KEY)).toBe('older');
    expect(names()).toEqual(['start']);
    expect(leave).toHaveBeenCalledOnce();
  });

  it('replaces and ends the earlier session once a new link worked', async () => {
    sessionStorage.setItem(KEY, 'older');
    await open().open();
    expect(sessionStorage.getItem(KEY)).toBe('secret');
    expect(requests[1]).toMatchObject({ path: 'end', body: { session: 'older' } });
  });

  it.each([429, 500, undefined])('offers to try a start again after %s, once at a time', async (status) => {
    answers = [status, 200];
    const session = open();
    await session.open();
    expect(shown.at(-1)).toBe('unreachable');
    const first = session.retry();
    void session.retry();
    await first;
    expect(names()).toEqual(['start', 'start']);
    expect(shown.at(-1)).toBe('active');
  });

  it('asks again, waiting longer each time, and then keeps the session for Try again', async () => {
    sessionStorage.setItem(KEY, 'secret');
    answers = [503];
    const session = open({ token: undefined });
    void session.open();
    for (const [wait, count] of [[0, 1], [999, 1], [1, 2], [1999, 2], [1, 3], [3999, 3], [1, 4]] as const) {
      await vi.advanceTimersByTimeAsync(wait);
      expect(requests).toHaveLength(count);
    }
    expect(shown.at(-1)).toBe('unreachable');
    expect(sessionStorage.getItem(KEY)).toBe('secret');
    answers = [200];
    await session.retry();
    expect(names()).toEqual(Array(5).fill('guide'));
    expect(shown.at(-1)).toBe('active');
  });

  it('ends on a 401 and forgets the session', async () => {
    const session = open();
    await session.open();
    answers = [401];
    await session.check();
    expect(shown.at(-1)).toBe('ended');
    expect(sessionStorage.getItem(KEY)).toBeNull();
    await session.check();
    expect(names()).toEqual(['start', 'guide']);
  });

  it('asks the server when the time seems to be up, and ends only when the server says so', async () => {
    const session = open();
    await session.open();
    vi.advanceTimersByTime(3_599_000);
    await session.tick();
    expect(names()).toEqual(['start']);
    // The clock of the computer jumped: the server still has the session.
    vi.advanceTimersByTime(7_200_000);
    await session.tick();
    expect(shown.at(-1)).toBe('active');
    expect(sessionStorage.getItem(KEY)).toBe('secret');
    answers = [401];
    vi.advanceTimersByTime(3_600_000);
    await session.tick();
    expect(shown.at(-1)).toBe('ended');
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(names()).toEqual(['start', 'guide', 'guide']);
  });

  it('keeps the session while the server did not hear of the end, and tries again', async () => {
    const session = open();
    await session.open();
    answers = [503, 200];
    const closing = session.close();
    expect(shown.at(-1)).toBe('ending');
    await closing;
    expect(shown.at(-1)).toBe('not_ended');
    expect(sessionStorage.getItem(KEY)).toBe('secret');
    expect(leave).not.toHaveBeenCalled();
    await session.retry();
    expect(names()).toEqual(['start', 'end', 'end']);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(leave).toHaveBeenCalledOnce();
  });

  it('gives the session up when the person closes all the same, and stays on the page while offline', async () => {
    const session = open();
    await session.open();
    answers = [undefined];
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await session.close();
    expect(shown.at(-1)).toBe('not_ended');
    await session.close();
    expect(shown.at(-1)).toBe('left');
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(leave).not.toHaveBeenCalled();
    expect(names()).toEqual(['start', 'end']);
  });

  it('ends the session on the server before it leaves, and only once', async () => {
    const session = open();
    await session.open();
    const closing = session.close();
    void session.close();
    expect(leave).not.toHaveBeenCalled();
    await closing;
    expect(requests[1]).toMatchObject({ path: 'end', body: { session: 'secret' }, init: { keepalive: true } });
    expect(names()).toEqual(['start', 'end']);
    expect(leave).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('ends a session that arrives after the person closed the studio', async () => {
    const session = open();
    const opening = session.open();
    await session.close();
    await opening;
    expect(names()).toEqual(['start', 'end']);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('leaves a page that the browser kept, when the session ended meanwhile', async () => {
    const session = open();
    await session.open();
    await session.restored();
    expect(leave).not.toHaveBeenCalled();
    sessionStorage.removeItem(KEY);
    await session.restored();
    expect(leave).toHaveBeenCalledOnce();
  });

  /** Requests that wait until the test answers them, or until they are given up. */
  function holdRequests() {
    const held: { path: string; answer(status: number): void }[] = [];
    vi.stubGlobal(
      'fetch',
      (url: string, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          const path = url.replace('https://api.example.com/sdk/studio/', '');
          held.push({ path, answer: (status) => resolve(path === 'end' && status === 204 ? new Response(null, { status }) : Response.json(studioGuide, { status })) });
        }),
    );
    return held;
  }

  /** A session that is open, with a check that waits for its answer. */
  async function checking() {
    sessionStorage.setItem(KEY, 'secret');
    const held = holdRequests();
    const session = open({ token: undefined });
    const opening = session.open();
    held[0]!.answer(200);
    await opening;
    const check = session.check();
    return { session, held, check };
  }

  it('sends one request at a time', async () => {
    const { session, held, check } = await checking();
    void session.check();
    vi.setSystemTime(Date.now() + 7_200_000);
    void session.tick();
    expect(held.map(({ path }) => path)).toEqual(['guide', 'guide']);
    held[1]!.answer(200);
    await check;
  });

  it('keeps showing that it is ending when the answer of an earlier check arrives', async () => {
    const { session, held, check } = await checking();
    void session.close();
    held[1]!.answer(200);
    await check;
    expect(shown.at(-1)).toBe('ending');
  });

  it('keeps saying that the session has not ended when the answer of an earlier check arrives', async () => {
    const { session, held, check } = await checking();
    const closing = session.close();
    held[2]!.answer(503);
    await closing;
    held[1]!.answer(200);
    await check;
    expect(shown.at(-1)).toBe('not_ended');
  });

  it('gives a request up after 10 seconds', async () => {
    holdRequests();
    void open().open();
    await vi.advanceTimersByTimeAsync(9999);
    expect(shown.at(-1)).toBe('connecting');
    await vi.advanceTimersByTimeAsync(1);
    expect(shown.at(-1)).toBe('unreachable');
  });

  it('says that it is closed before it loads the page again, as the person may stay on it', async () => {
    const session = open();
    await session.open();
    leave.mockImplementation(() => expect(shown.at(-1)).toBe('left'));
    await session.close();
    expect(leave).toHaveBeenCalledOnce();
    expect(shown.at(-1)).toBe('left');
  });

  it('does not say that guides come back while the session of an earlier link is still to go on', async () => {
    sessionStorage.setItem(KEY, 'older');
    answers = [401];
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const session = open();
    await session.open();
    await session.close();
    expect(shown.at(-1)).toBe('left_older');
    expect(leave).not.toHaveBeenCalled();
  });

  it('says when the snippet has no apiUrl', async () => {
    await open({ apiUrl: undefined }).open();
    expect(shown).toEqual(['not_set_up']);
    expect(requests).toEqual([]);
  });
});

describe('save', () => {
  const element = { selectors: [{ kind: 'testid' as const, value: 'go' }], grade: 'stable' as const };
  const started = async () => {
    const session = open();
    await session.open();
    requests.length = 0;
    return session;
  };

  it('sends the element with the session', async () => {
    const session = await started();
    await expect(session.save(element)).resolves.toBe('saved');
    expect(requests).toMatchObject([{ path: 'element', body: { projectKey: 'demo', session: 'secret', element } }]);
  });

  it.each([
    [400, 'invalid'],
    [409, 'conflict'],
  ])('takes a %s as an answer about the pick, and keeps the session', async (status, result) => {
    const session = await started();
    answers = [status];
    await expect(session.save(element)).resolves.toBe(result);
    expect(shown.at(-1)).toBe('active');
    expect(sessionStorage.getItem(KEY)).toBe('secret');
  });

  it('forgets the session on a 401', async () => {
    const session = await started();
    answers = [401];
    await expect(session.save(element)).resolves.toBe('over');
    expect(shown.at(-1)).toBe('ended');
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it.each([429, 500, undefined])('asks the draft whether it was saved after %s', async (status) => {
    const session = await started();
    answers = [status, 200];
    await expect(session.save(element)).resolves.toBe('not_saved');
    expect(names()).toEqual(['element', 'guide']);
    expect(shown.at(-1)).toBe('active');
  });

  it('says that Fnara cannot be reached when the draft cannot be asked either', async () => {
    const session = await started();
    answers = [500];
    const saved = session.save(element);
    await vi.advanceTimersByTimeAsync(7000);
    await expect(saved).resolves.toBe('unreachable');
    expect(shown.at(-1)).toBe('unreachable');
    expect(sessionStorage.getItem(KEY)).toBe('secret');
  });

  it('sends nothing without an active session', async () => {
    await expect(open().save(element)).resolves.toBe('over');
    expect(requests).toEqual([]);
  });

  it('finds the element in the draft at each slot, whatever the order of its keys', () => {
    const at = (slot: object, draft: object) => savedAt({ ...studioGuide, slot, guide: { draft } } as unknown as StudioGuide, element);
    const saved = { grade: 'stable', selectors: [{ value: 'go', kind: 'testid' }] };
    expect(at({ kind: 'trigger' }, { targeting: { trigger: { element: saved } } })).toBe(true);
    expect(at({ kind: 'hotspot', hotspotId: 'h' }, { content: { hotspots: [{ id: 'h', element: saved }] } })).toBe(true);
    expect(at({ kind: 'item', itemId: 'i' }, { content: { items: [{ id: 'i', doneWhen: { element: saved } }] } })).toBe(true);
    expect(at({ kind: 'step', stepId: 's', field: 'element' }, { content: { steps: [{ id: 's', element: saved }] } })).toBe(true);
    expect(at({ kind: 'step', stepId: 's', field: 'skipWhen' }, { content: { steps: [{ id: 's', skipWhen: { element: saved } }] } })).toBe(true);
    expect(at({ kind: 'step', stepId: 's', field: 'element' }, { content: { steps: [{ id: 's' }] } })).toBe(false);
    expect(at({ kind: 'trigger' }, {})).toBe(false);
  });
});

describe('bar', () => {
  const bar = () => document.getElementById(STUDIO_ROOT_ID)!.shadowRoot!;

  it('says each change once, and the time only when the end is near', () => {
    const view = createBar({ onRetry: () => {}, onClose: () => {} });
    const status = () => bar().querySelector('[role=status]')!.textContent;
    const endsAt = Date.now() + 3_600_000;
    view.show({ name: 'active', studio: studioGuide, endsAt });
    // A live region has to be there before its first text.
    expect(status()).toBe('');
    vi.advanceTimersByTime(100);
    expect(status()).toContain('Studio open for Welcome tour');
    vi.advanceTimersByTime(119_900);
    view.show({ name: 'active', studio: studioGuide, endsAt });
    expect(bar().textContent).toContain('58 minutes left');
    expect(status()).toContain('60 minutes left');
    vi.advanceTimersByTime(53 * 60_000);
    view.show({ name: 'active', studio: studioGuide, endsAt });
    expect(status()).toContain('This session ends in 5 minutes');
    view.show({ name: 'ended' });
    expect(status()).toContain('This session has ended');
  });

  it('comes back when the website renders its body anew', () => {
    const view = createBar({ onRetry: () => {}, onClose: () => {} });
    document.body.innerHTML = '';
    expect(document.getElementById(STUDIO_ROOT_ID)).toBeNull();
    view.restore();
    expect(bar().querySelector('section')).not.toBeNull();
  });

  it('names what the element is for', () => {
    const of = (slot: object, content: object = {}) => purpose({ ...studioGuide, slot, guide: { ...studioGuide.guide, draft: { content } } } as unknown as StudioGuide);
    expect(purpose(studioGuide)).toBe('Step 2: the element to open first');
    expect(of({ kind: 'trigger' })).toBe('The element that starts this guide');
    expect(of({ kind: 'hotspot', hotspotId: 'h' }, { hotspots: [{ id: 'h' }] })).toBe('Hotspot 1: where it sits');
    expect(of({ kind: 'item', itemId: 'i' }, { items: [{ id: 'i', title: 'Invite' }] })).toBe('Checklist item “Invite”: the element that completes it');
    expect(of({ kind: 'step', stepId: 'gone', field: 'element' })).toBe('A step that was removed: the element it points at');
  });
});
