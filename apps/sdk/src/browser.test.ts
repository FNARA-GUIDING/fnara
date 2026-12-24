import pointer from '@fnara/contracts/fixtures/pointer.json';
import release from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import snippet from '../snippet.html?raw';
import type * as Sdk from './index.js';
import { fakeFetch } from './testing/fake-fetch.js';

type Stub = typeof Sdk & { q?: unknown[] };
const page = globalThis as { Fnara?: Stub };
const { pushState, replaceState } = history;

const core = { identify: vi.fn(), track: vi.fn(), start: vi.fn(), page: vi.fn(), reset: vi.fn(), loadStudio: vi.fn() };
const createCore = vi.fn();

/** Runs the snippet the way a page does, up to the point where the browser loads the script. */
function pasteSnippet(): Stub {
  const code = /<script>([\s\S]*)<\/script>/.exec(snippet)![1]!;
  new Function(code.replace('SDK_URL', 'https://cdn.example.com/v1/fnara.js').replace(/^ {2}Fnara\.init/m, '  window.Fnara.init'))();
  return page.Fnara!;
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  createCore.mockReturnValue(core);
  vi.doMock('./core.js', () => ({ createCore }));
});
afterEach(() => {
  delete page.Fnara;
  document.head.innerHTML = '';
  Object.assign(history, { pushState, replaceState });
  vi.doUnmock('./core.js');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('script tag', () => {
  it('replays the calls made before the script loaded, in order', async () => {
    const stub = pasteSnippet();
    expect(document.head.querySelector('script')).toMatchObject({ src: 'https://cdn.example.com/v1/fnara.js', async: true });
    stub.identify('u1', { plan: 'pro' }, { hash: 'abc' });
    stub.track('opened');
    stub.start('welcome-tour');
    stub.page();
    stub.reset();
    stub.loadStudio();
    await import('./browser.js');
    expect(createCore).toHaveBeenCalledExactlyOnceWith({ projectKey: 'PROJECT_KEY', pointerUrl: 'POINTER_URL', apiUrl: 'API_URL' });
    expect(core.identify).toHaveBeenCalledExactlyOnceWith('u1', { plan: 'pro' }, { hash: 'abc' });
    expect(core.track).toHaveBeenCalledExactlyOnceWith('opened');
    expect(core.start).toHaveBeenCalledExactlyOnceWith('welcome-tour');
    const order = [core.identify, core.track, core.start, core.page, core.reset, core.loadStudio].map((f) => f.mock.invocationCallOrder[0]!);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(page.Fnara).not.toBe(stub);
    expect(page.Fnara).toHaveProperty('track');
  });

  it('serves a stub function the page kept', async () => {
    const { track } = pasteSnippet();
    await import('./browser.js');
    track('later');
    expect(core.track).toHaveBeenCalledExactlyOnceWith('later');
  });

  it('hands the nonce of the snippet to the script', () => {
    const inline = document.createElement('script');
    inline.nonce = 'n0nce';
    vi.spyOn(document, 'currentScript', 'get').mockReturnValue(inline);
    pasteSnippet();
    expect(document.head.querySelector('script')?.nonce).toBe('n0nce');
  });

  it('works without the snippet, and keeps the first copy', async () => {
    await import('./browser.js');
    const first = page.Fnara;
    expect(first).toHaveProperty('init');
    vi.resetModules();
    await import('./browser.js');
    expect(page.Fnara).toBe(first);
  });

  it('knows the folder and the nonce of its own script tag', async () => {
    const script = document.createElement('script');
    script.src = 'https://cdn.example.com/v1/fnara.js?x=1';
    script.nonce = 'n0nce';
    vi.spyOn(document, 'currentScript', 'get').mockReturnValue(script);
    await import('./browser.js');
    expect((await import('./files.js')).origin).toEqual({ filesUrl: 'https://cdn.example.com/v1/', nonce: 'n0nce' });
  });
});

describe('public calls', () => {
  it('wait for init, and only the first valid init counts', async () => {
    const sdk = await import('./index.js');
    sdk.track('early');
    sdk.init(undefined as never);
    sdk.init({ projectKey: '', pointerUrl: 'x' });
    expect(createCore).not.toHaveBeenCalled();
    sdk.init({ projectKey: 'demo', pointerUrl: 'x' });
    sdk.init({ projectKey: 'other', pointerUrl: 'x' });
    expect(createCore).toHaveBeenCalledOnce();
    expect(core.track).toHaveBeenCalledExactlyOnceWith('early');
  });

  it('never throw, whatever breaks inside', async () => {
    const boom = () => {
      throw new Error('SDK bug');
    };
    const sdk = await import('./index.js');
    createCore.mockImplementationOnce(boom);
    expect(() => sdk.init({ projectKey: 'demo', pointerUrl: 'x' })).not.toThrow();
    sdk.init({ projectKey: 'demo', pointerUrl: 'x' });
    for (const name of ['identify', 'track', 'start', 'page', 'reset', 'loadStudio'] as const) {
      core[name].mockImplementation(boom);
      expect(() => (sdk[name] as (arg: string) => void)('x')).not.toThrow();
      core[name].mockRejectedValue(new Error('SDK bug'));
      (sdk[name] as (arg: string) => void)('x');
      expect(core[name]).toHaveBeenCalledTimes(2);
    }
    // An unhandled rejection would fail the run here.
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  it('load the studio only on request', async () => {
    vi.doUnmock('./core.js');
    const { fetch } = fakeFetch({ 'https://cdn.example.com/demo.json': pointer, [pointer.url]: release });
    vi.stubGlobal('fetch', fetch);
    const sdk = await import('./index.js');
    sdk.init({ projectKey: 'demo', pointerUrl: 'https://cdn.example.com/demo.json', studioUrl: 'https://cdn.example.com/studio.js' });
    expect(document.head.querySelector('script')).toBeNull();
    sdk.loadStudio();
    expect(document.head.querySelector('script')?.src).toBe('https://cdn.example.com/studio.js');
  });
});
