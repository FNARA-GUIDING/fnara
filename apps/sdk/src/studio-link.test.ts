import pointer from '@fnara/contracts/fixtures/pointer.json';
import release from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import snippet from '../snippet.html?raw';
import type * as Sdk from './index.js';
import { fakeFetch } from './testing/fake-fetch.js';

const KEY = 'fnara:demo:studio';
const FILES = 'https://cdn.example.com/v1/';
const options = { projectKey: 'demo', pointerUrl: 'https://cdn.example.com/demo.json', apiUrl: 'https://api.example.com', filesUrl: FILES };
const page = globalThis as { Fnara?: unknown; FnaraStudio?: unknown };

const createCore = vi.fn();
const core = { track: vi.fn() };
const studio = { start: vi.fn() };
const { pushState, replaceState } = history;

/** A page load at this address. The SDK reads it as soon as it runs. */
async function open(address: string): Promise<typeof Sdk> {
  replaceState.call(history, { site: 1 }, '', address);
  return import('./index.js');
}

const script = () => document.head.querySelector<HTMLScriptElement>('script[src$="fnara-studio.js"]');

/** The browser ran the studio file, or could not load it. */
async function arrive(ran = true): Promise<void> {
  if (ran) page.FnaraStudio = studio;
  script()!.dispatchEvent(new Event(ran ? 'load' : 'error'));
  await new Promise((resolve) => setTimeout(resolve));
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  createCore.mockReturnValue(core);
  vi.doMock('./core.js', () => ({ createCore }));
});
afterEach(() => {
  delete page.Fnara;
  delete page.FnaraStudio;
  document.head.innerHTML = '';
  sessionStorage.clear();
  localStorage.clear();
  Object.assign(history, { pushState, replaceState });
  vi.doUnmock('./core.js');
});

describe('studio link', () => {
  it.each([
    ['/home#fnara-studio=abc_-1', '/home'],
    ['/home?a=1#fnara-studio=abc_-1', '/home?a=1'],
    ['/app#/reports?tab=2&x=a%20b&fnara-studio=abc_-1', '/app#/reports?tab=2&x=a%20b'],
    ['/app##top&&fnara-studio=abc_-1', '/app##top&'],
    ['/app#fnara-studio=old&fnara-studio=abc_-1', '/app#fnara-studio=old'],
    ['/app#/a&fnara-studio=abc_-1?added=1', '/app#/a?added=1'],
  ])('takes the token out of %s', async (address, rest) => {
    const wrapped = vi.fn();
    history.replaceState = wrapped;
    await open(address);
    expect(location.href).toBe(`https://app.example.com${rest}`);
    expect(history.state).toEqual({ site: 1 });
    expect((await import('./studio-link.js')).studioLink.token).toBe('abc_-1');
    // A router or a tracker that wraps `history` hears nothing of the old address.
    expect(wrapped).not.toHaveBeenCalled();
  });

  it.each(['/home', '/home#section', '/home?fnara-studio=abc', '/home#my-fnara-studio=abc'])('leaves %s alone', async (address) => {
    const sdk = await open(address);
    sdk.init(options);
    expect(location.href).toBe(`https://app.example.com${address}`);
    expect(createCore).toHaveBeenCalledOnce();
    expect(script()).toBeNull();
  });

  it('loads the studio from the folder of the other files, with the nonce, and creates no core', async () => {
    const sdk = await open('/home#fnara-studio=abc');
    (await import('./files.js')).origin.nonce = 'n0nce';
    sdk.track('before');
    sdk.init(options);
    sdk.init(options);
    sdk.track('after');
    sdk.identify('u1');
    expect(document.head.querySelectorAll('script')).toHaveLength(1);
    expect(script()).toMatchObject({ src: `${FILES}fnara-studio.js`, nonce: 'n0nce' });
    await arrive();
    expect(studio.start).toHaveBeenCalledExactlyOnceWith({ projectKey: 'demo', apiUrl: 'https://api.example.com', token: 'abc', storageKey: KEY });
    expect(createCore).not.toHaveBeenCalled();
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain('abc');
  });

  it('keeps the token until a late init', async () => {
    const sdk = await open('/home#fnara-studio=abc');
    // The site moved on before it called `init`.
    history.pushState(null, '', '/later');
    sdk.init(options);
    await arrive();
    expect(studio.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ token: 'abc' }));
  });

  it('starts the studio again while this tab has a session, and only then', async () => {
    sessionStorage.setItem('fnara:other:studio', 'secret');
    (await open('/home')).init(options);
    expect(script()).toBeNull();
    expect(createCore).toHaveBeenCalledOnce();

    vi.resetModules();
    createCore.mockClear();
    sessionStorage.setItem(KEY, 'secret');
    (await open('/home')).init(options);
    await arrive();
    expect(studio.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ token: undefined, storageKey: KEY }));
    expect(createCore).not.toHaveBeenCalled();
  });

  it('gives the page its guides when the studio file cannot be loaded', async () => {
    const sdk = await open('/home#fnara-studio=abc');
    sdk.track('early');
    sdk.init(options);
    expect(createCore).not.toHaveBeenCalled();
    await arrive(false);
    expect(createCore).toHaveBeenCalledOnce();
    expect(core.track).toHaveBeenCalledExactlyOnceWith('early');
  });

  it('is taken by the snippet, before the SDK has loaded', async () => {
    vi.doUnmock('./core.js');
    const fetch = vi.fn(fakeFetch({ [options.pointerUrl]: pointer, [pointer.url]: release }).fetch);
    vi.stubGlobal('fetch', fetch);
    replaceState.call(history, null, '', '/app#/route?x=1&fnara-studio=abc');
    const code = /<script>([\s\S]*)<\/script>/.exec(snippet)![1]!;
    new Function(code.replace('SDK_URL', `${FILES}fnara.js`).replace(/^ {2}Fnara\.init/m, '  window.Fnara.init'))();
    expect(location.href).toBe('https://app.example.com/app#/route?x=1');
    expect((page.Fnara as { studio: string }).studio).toBe('abc');

    const tag = document.createElement('script');
    tag.src = `${FILES}fnara.js`;
    vi.spyOn(document, 'currentScript', 'get').mockReturnValue(tag);
    await import('./browser.js');
    expect(script()?.src).toBe(`${FILES}fnara-studio.js`);
    await arrive();
    expect(studio.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ token: 'abc', projectKey: 'PROJECT_KEY' }));
    expect(fetch).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});
