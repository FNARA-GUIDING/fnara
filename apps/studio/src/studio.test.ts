import type { StudioGuide, StudioStart } from '@fnara/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBar, STUDIO_ROOT_ID } from './bar.js';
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
    if (path === 'end') return new Response(null, { status: 204 });
    return Response.json(path === 'start' ? { session: 'secret', ...studioGuide } : studioGuide, { status });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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

  it('drops the session of an earlier link for a new one', async () => {
    sessionStorage.setItem(KEY, 'older');
    answers = [401];
    await open().open();
    expect(names()).toEqual(['start']);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(shown.at(-1)).toBe('bad_link');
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

  it('ends when its time is up', async () => {
    const session = open();
    await session.open();
    vi.advanceTimersByTime(3_599_000);
    session.tick();
    expect(shown.at(-1)).toBe('active');
    vi.advanceTimersByTime(1000);
    session.tick();
    expect(shown.at(-1)).toBe('ended');
    expect(sessionStorage.getItem(KEY)).toBeNull();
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

  it('says when the snippet has no apiUrl', async () => {
    await open({ apiUrl: undefined }).open();
    expect(shown).toEqual(['not_set_up']);
    expect(requests).toEqual([]);
  });
});

describe('bar', () => {
  const bar = () => document.getElementById(STUDIO_ROOT_ID)!.shadowRoot!;

  it('says each change once, and the time only when the end is near', () => {
    const view = createBar({ onRetry: () => {}, onClose: () => {} });
    const status = () => bar().querySelector('[role=status]')!.textContent;
    const endsAt = Date.now() + 3_600_000;
    view.show({ name: 'active', studio: studioGuide, endsAt });
    expect(status()).toContain('Studio open for Welcome tour');
    vi.advanceTimersByTime(120_000);
    view.show({ name: 'active', studio: studioGuide, endsAt });
    expect(bar().textContent).toContain('58 minutes left');
    expect(status()).toContain('60 minutes left');
    vi.advanceTimersByTime(53 * 60_000);
    view.show({ name: 'active', studio: studioGuide, endsAt });
    expect(status()).toContain('This session ends in 5 minutes');
    view.show({ name: 'ended' });
    expect(status()).toContain('This session has ended');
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
