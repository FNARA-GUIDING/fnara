import pointer from '@fnara/contracts/fixtures/pointer.json';
import release from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRelease } from './release.js';
import { fakeFetch } from './testing/fake-fetch.js';

const POINTER = 'https://cdn.example.com/demo.json';

function serve(files: Record<string, unknown>) {
  const { fetch, calls } = fakeFetch(files);
  vi.stubGlobal('fetch', fetch);
  return calls;
}
const load = () => loadRelease('demo', POINTER);

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('loadRelease', () => {
  it('loads the pointer, then the release it names', async () => {
    const calls = serve({ [POINTER]: pointer, [pointer.url]: release });
    expect(await load()).toEqual(release);
    expect(calls).toEqual([POINTER, pointer.url]);
  });

  it('does not load the same release twice', async () => {
    serve({ [POINTER]: pointer, [pointer.url]: release });
    await load();
    const calls = serve({ [POINTER]: pointer });
    expect(await load()).toEqual(release);
    expect(calls).toEqual([POINTER]);
  });

  it('switches to a new release', async () => {
    serve({ [POINTER]: pointer, [pointer.url]: release });
    await load();
    const next = { ...release, number: 13 };
    serve({ [POINTER]: { release: 13, url: 'https://cdn.example.com/13.json' }, 'https://cdn.example.com/13.json': next });
    expect((await load())?.number).toBe(13);
  });

  const nextPointer = { release: 13, url: 'https://cdn.example.com/13.json' };
  it.each<[string, Record<string, unknown>]>([
    ['the network is down', { [POINTER]: new TypeError('Failed to fetch') }],
    ['the pointer is missing', {}],
    ['the pointer is not JSON', { [POINTER]: '<html>' }],
    ['the pointer is empty', { [POINTER]: null }],
    ['the pointer names no release', { [POINTER]: { release: 13 }, undefined: { ...release, number: 13 } }],
    ['the release is missing', { [POINTER]: nextPointer }],
    ['the release has an unknown schema version', { [POINTER]: nextPointer, [nextPointer.url]: { ...release, schemaVersion: 2 } }],
    ['the release has no flows', { [POINTER]: nextPointer, [nextPointer.url]: { schemaVersion: 1 } }],
  ])('keeps the cached release when %s, and has none without a cache', async (_, files) => {
    serve(files);
    expect(await load()).toBeUndefined();
    serve({ [POINTER]: pointer, [pointer.url]: release });
    await load();
    serve(files);
    expect(await load()).toEqual(release);
  });

  it('gives up on a server that never answers', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) =>
      new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(signal!.reason))));
    const loading = load();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await loading).toBeUndefined();
  });

  it('ignores a cached release it does not know, and a broken cache', async () => {
    for (const cached of [JSON.stringify({ url: pointer.url, release: { ...release, schemaVersion: 2 } }), '{']) {
      localStorage.setItem('fnara:demo:release', cached);
      serve({ [POINTER]: pointer, [pointer.url]: release });
      expect(await load()).toEqual(release);
    }
  });

  it('does not fill the storage of the page with a huge release', async () => {
    serve({ [POINTER]: pointer, [pointer.url]: { ...release, padding: 'x'.repeat(1_000_000) } });
    expect(await load()).toMatchObject({ number: 12 });
    expect(localStorage.length).toBe(0);
  });

  it('works without storage', async () => {
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError');
    });
    serve({ [POINTER]: pointer, [pointer.url]: release });
    expect(await load()).toEqual(release);
  });
});
