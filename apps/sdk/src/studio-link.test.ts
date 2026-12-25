import pointer from '@fnara/contracts/fixtures/pointer.json';
import release from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import snippet from '../snippet.html?raw';
import type * as Sdk from './index.js';
import { fakeFetch } from './testing/fake-fetch.js';

const KEY = 'fnara:demo:studio';
/** As the API makes them: 32 random bytes in base64url. */
const TOKEN = 'abc_-12345678901234567890123456789012345678';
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
  /** `T` stands for a token of the right form. */
  const LINKS = [
    ['/home#fnara-studio=T', '/home'],
    ['/home?a=1#fnara-studio=T', '/home?a=1'],
    ['/app#/reports?tab=2&x=a%20b&fnara-studio=T', '/app#/reports?tab=2&x=a%20b'],
    ['/app##top&&fnara-studio=T', '/app##top&'],
    ['/app#fnara-studio=old&fnara-studio=T', '/app#fnara-studio=old'],
    ['/app#/a&fnara-studio=T?added=1', '/app#/a?added=1'],
    ['/app#fnara-studio=T&utm=1', '/app#utm=1'],
  ];
  const NO_LINKS = [
    '/home',
    '/home#section',
    '/home?fnara-studio=T',
    '/home#my-fnara-studio=T',
    '/home#fnara-studio=',
    '/home#fnara-studio=abc',
    `/home#fnara-studio=${TOKEN.slice(1)}`,
    '/home#fnara-studio=Tx',
    '/home#fnara-studio=T%zz',
    '/home#fnara-studio=T/def',
  ];
  const real = (address: string) => address.replace(/T(?![a-z])|T(?=x)/, TOKEN);
  /** Runs the snippet, up to the point where the browser loads the script. */
  function pasteSnippet(): { studio?: string } {
    const code = /<script>([\s\S]*)<\/script>/.exec(snippet)![1]!;
    new Function(code.replace('SDK_URL', `${FILES}fnara.js`).replace(/^ {2}Fnara\.init/m, '  window.Fnara.init'))();
    return page.Fnara as { studio?: string };
  }

  it.each(LINKS)('takes the token out of %s, in the SDK and in the snippet alike', async (address, rest) => {
    const wrapped = vi.fn();
    history.replaceState = wrapped;
    await open(real(address!));
    expect(location.href).toBe(`https://app.example.com${rest}`);
    expect(history.state).toEqual({ site: 1 });
    expect((await import('./studio-link.js')).studioLink.token).toBe(TOKEN);
    // A router or a tracker that wraps `history` hears nothing of the old address.
    expect(wrapped).not.toHaveBeenCalled();

    replaceState.call(history, null, '', real(address!));
    expect(pasteSnippet().studio).toBe(TOKEN);
    expect(location.href).toBe(`https://app.example.com${rest}`);
  });

  it.each(NO_LINKS)('sees no link in %s: the guides stay on, and nothing is loaded or removed', async (address) => {
    sessionStorage.setItem('fnara:other:studio', 'kept');
    replaceState.call(history, null, '', real(address));
    const before = location.href;
    expect(pasteSnippet().studio).toBeUndefined();
    delete page.Fnara;
    document.head.innerHTML = '';
    (await import('./index.js')).init(options);
    expect(location.href).toBe(before);
    expect(createCore).toHaveBeenCalledOnce();
    expect(script()).toBeNull();
    expect(sessionStorage.getItem('fnara:other:studio')).toBe('kept');
  });

  it('holds no backslash, which a JavaScript template string would take away', () => {
    expect(snippet).not.toContain('\\');
  });

  it('forgets the token in the stub when the SDK does not load', () => {
    replaceState.call(history, null, '', `/home#fnara-studio=${TOKEN}`);
    const stub = pasteSnippet();
    document.head.querySelector('script')!.dispatchEvent(new Event('error'));
    expect(stub).not.toHaveProperty('studio');
  });

  it('still hands the token over and loads the SDK when the browser refuses the new address', () => {
    replaceState.call(history, null, '', `/home#fnara-studio=${TOKEN}`);
    vi.spyOn(History.prototype, 'replaceState').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(pasteSnippet().studio).toBe(TOKEN);
    expect(document.head.querySelector('script')).not.toBeNull();
    vi.restoreAllMocks();
  });

  it('loads the studio from the folder of the other files, with the nonce, and creates no core', async () => {
    const sdk = await open('/home#fnara-studio=' + TOKEN);
    (await import('./files.js')).origin.nonce = 'n0nce';
    sdk.track('before');
    sdk.init(options);
    sdk.init(options);
    sdk.track('after');
    sdk.identify('u1');
    expect(document.head.querySelectorAll('script')).toHaveLength(1);
    expect(script()).toMatchObject({ src: `${FILES}fnara-studio.js`, nonce: 'n0nce' });
    await arrive();
    expect(studio.start).toHaveBeenCalledExactlyOnceWith({ projectKey: 'demo', apiUrl: 'https://api.example.com', token: TOKEN, storageKey: KEY });
    expect(createCore).not.toHaveBeenCalled();
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(TOKEN);
  });

  it('keeps the token until a late init', async () => {
    const sdk = await open('/home#fnara-studio=' + TOKEN);
    // The site moved on before it called `init`.
    history.pushState(null, '', '/later');
    sdk.init(options);
    await arrive();
    expect(studio.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ token: TOKEN }));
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
    const sdk = await open('/home#fnara-studio=' + TOKEN);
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
    replaceState.call(history, null, '', '/app#/route?x=1&fnara-studio=' + TOKEN);
    const code = /<script>([\s\S]*)<\/script>/.exec(snippet)![1]!;
    new Function(code.replace('SDK_URL', `${FILES}fnara.js`).replace(/^ {2}Fnara\.init/m, '  window.Fnara.init'))();
    expect(location.href).toBe('https://app.example.com/app#/route?x=1');
    expect((page.Fnara as { studio: string }).studio).toBe(TOKEN);

    const tag = document.createElement('script');
    tag.src = `${FILES}fnara.js`;
    vi.spyOn(document, 'currentScript', 'get').mockReturnValue(tag);
    await import('./browser.js');
    expect(script()?.src).toBe(`${FILES}fnara-studio.js`);
    await arrive();
    expect(studio.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ token: TOKEN, projectKey: 'PROJECT_KEY' }));
    expect(fetch).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});
