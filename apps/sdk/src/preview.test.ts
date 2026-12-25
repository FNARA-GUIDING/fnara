/** What the preview draws and leaves alone. How it looks next to the player is tested in `apps/demo/tests/preview.spec.ts`. */
import type { Block, PreviewInput, Release, TourStep } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { httpUrlSchema, youtubeUrlSchema } from '@fnara/contracts/schemas';
import { OVERLAY_ROOT_ID } from '@fnara/ui-primitives';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { show } from './preview.js';

const { theme, languages } = fixture as Release;
const VIDEO = 'https://youtu.be/M7lc1UVf-VE';
const video = (url = VIDEO, id = 'video'): Block => ({ type: 'video', id, url });
const heading = (text: string): Block => ({ type: 'heading', id: 'title', text });

function step(more: Partial<TourStep> = {}): TourStep {
  return { id: 'one', blocks: [heading('Hello')], placement: 'center', size: 'small', dim: true, advance: { type: 'button' }, onMissing: 'wait', ...more };
}

const input = (steps: TourStep[], more: Partial<PreviewInput> = {}): PreviewInput => ({
  flow: { id: 'welcome-tour', type: 'tour', content: { steps, showBack: true, showProgress: true } },
  stepId: 'one',
  theme,
  languages,
  language: 'en',
  ...more,
});

/** The preview as a page loads it: it keeps what came before the body until then, so these tests each need their own. */
async function freshShow(): Promise<typeof show> {
  vi.resetModules();
  return (await import('./preview.js')).show;
}

const root = () => document.getElementById(OVERLAY_ROOT_ID)?.shadowRoot;
const find = <E extends Element = HTMLElement>(selector: string) => root()!.querySelector<E>(selector)!;
const body = () => [...find('.body').children].map((part) => `${part.tagName.toLowerCase()}.${part.className}`);

afterEach(() => {
  // A step that does not exist clears the preview.
  show(input([]));
  // What a fresh module drew.
  document.getElementById(OVERLAY_ROOT_ID)?.remove();
  vi.restoreAllMocks();
});

describe('the preview', () => {
  const picture = (id: string, url: string, alt: string): Block => ({ type: 'image', id, url, alt });
  const BOATS = 'https://cdn.example.com/boats.png';
  const SEA = 'https://cdn.example.com/sea.png';
  const twoLanguages: PreviewInput['languages'] = {
    main: { code: 'en', direction: 'ltr' },
    translations: [{ code: 'ar', direction: 'rtl', texts: { 'flows.welcome-tour.content.steps.one.blocks.a.alt': 'قوارب' } }],
  };
  const drawn = (blocks: Block[], language = 'en') => input([step({ blocks })], { languages: twoLanguages, language });
  /** None loads here, so each gets the look of one that does not. */
  const fail = () => root()!.querySelectorAll('img').forEach((image) => image.dispatchEvent(new Event('error')));
  const addresses = () => vi.spyOn(HTMLImageElement.prototype, 'src', 'set');

  it('asks for a picture once, whatever is typed as its description', () => {
    const set = addresses();
    show(drawn([picture('a', BOATS, '')]));
    fail();
    const shown = find('img');
    for (const alt of ['B', 'Bo', 'Boats']) show(drawn([picture('a', BOATS, alt)]));
    expect(set.mock.calls.filter(([url]) => url === BOATS)).toHaveLength(1);
    expect(find('img')).toBe(shown);
    expect([shown.getAttribute('alt'), shown.className]).toEqual(['Boats', 'broken']);
  });

  it('asks for no picture again after the language changed, however much is typed then', () => {
    const set = addresses();
    show(drawn([picture('b', BOATS, 'Boats')]));
    const shown = find('img');
    for (const text of ['A', 'Ab', 'Abc']) show(drawn([heading(text), picture('b', BOATS, 'Boats')], 'ar'));
    expect(set.mock.calls.filter(([url]) => url === BOATS)).toHaveLength(1);
    expect(find('img')).toBe(shown);
  });

  it('keeps pictures the same as a new card has them, after each kind of change', () => {
    const changes: [string, PreviewInput][] = [
      ['first', drawn([picture('a', BOATS, 'Boats'), picture('b', BOATS, 'More boats')])],
      ['a description', drawn([picture('a', BOATS, 'Old boats'), picture('b', BOATS, 'More boats')])],
      ['the language', drawn([picture('a', BOATS, 'Old boats'), picture('b', BOATS, 'More boats')], 'ar')],
      ['the order of two with one address', drawn([picture('b', BOATS, 'More boats'), picture('a', BOATS, 'Old boats')], 'ar')],
      ['no description', drawn([picture('b', BOATS, ''), picture('a', BOATS, 'Old boats')], 'ar')],
      ['back to the main language', drawn([picture('b', BOATS, ''), picture('a', BOATS, 'Old boats')])],
      ['an address', drawn([picture('b', SEA, 'The sea'), picture('a', BOATS, 'Old boats')])],
      ['the order of two addresses', drawn([picture('a', BOATS, 'Old boats'), picture('b', SEA, 'The sea')])],
    ];
    const card = () => find('dialog').cloneNode(true) as Element;
    const changed = changes.map(([name, value]) => {
      show(value);
      fail();
      return [name, value, card()] as const;
    });
    for (const [name, value, was] of changed) {
      show(input([]));
      show(value);
      fail();
      expect(was.outerHTML, name).toContain('class="broken"');
      expect(was.isEqualNode(card()), `${name}: ${was.outerHTML} against ${card().outerHTML}`).toBe(true);
    }
  });

  it('takes no focus, opens no modal dialog, waits for nothing, sends nothing and keeps nothing', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const showModal = vi.fn();
    Object.assign(HTMLElement.prototype, { showModal });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.useFakeTimers();
    const listen = vi.spyOn(EventTarget.prototype, 'addEventListener');
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    const read = vi.spyOn(Storage.prototype, 'getItem');

    show(input([step()]));
    show(input([step({ blocks: [heading('Changed')] })]));

    expect(find('dialog').hasAttribute('open')).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    for (const spy of [focus, showModal, fetch, listen, stored, read]) expect(spy).not.toHaveBeenCalled();
    delete (HTMLElement.prototype as Partial<HTMLDialogElement>).showModal;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not open the page of a button', () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    // In a new tab: the one action of a button that jsdom would show.
    show(input([step({ blocks: [{ type: 'button', id: 'go', label: 'Go', style: 'primary', action: { type: 'open_page', url: '/settings', newTab: true } }] })]));
    find('.button').click();
    expect(open).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('has no button in the Tab order, also after a change', () => {
    const button = (label: string): Block => ({ type: 'button', id: 'go', label, style: 'primary', action: { type: 'next' } });
    const steps = (label: string) => [step({ id: 'zero' }), step({ blocks: [button(label)] })];
    for (const label of ['Go', 'Changed']) {
      show(input(steps(label)));
      const buttons = [...root()!.querySelectorAll('button')];
      expect(buttons.map((each) => each.textContent)).toEqual(['', 'Back', label]);
      expect(buttons.map((each) => each.getAttribute('tabindex'))).toEqual(['-1', '-1', '-1']);
    }
  });

  it.each([
    ['no blocks', step({ blocks: [] })],
    ['no blocks and an element', step({ blocks: [], placement: 'auto', element: { selectors: [], grade: 'missing' } })],
    ['empty texts', step({ blocks: [heading(''), { type: 'text', id: 't', text: '' }, { type: 'button', id: 'b', label: '', style: 'primary', action: { type: 'open_page', url: 'htt', newTab: true } }] })],
    ['a side and no element yet', step({ placement: 'left' })],
  ])('draws an unfinished step: %s', (_, unfinished) => {
    show(input([unfinished]));
    expect(find('.card .close')).not.toBeNull();
  });

  it.each(['', 'h', 'https://', 'www.youtube.com', '/logout', '/a.png', 'a.png', '//cdn.example.com/a.png', 'https://someone@cdn.example.com/a.png', 'https://cdn.example.com/a b.png'])('loads nothing for the address %j', (url) => {
    show(input([step({ blocks: [video(url), { type: 'image', id: 'i', url, alt: 'A list' }] })]));
    expect(body()).toEqual(['div.placeholder', 'div.placeholder']);
    expect([...find('.body').children].map((part) => part.textContent)).toEqual(['Video', 'A list']);
  });

  it.each([
    'https://cdn.example.com/a.png',
    'HTTPS://CDN.EXAMPLE.COM/A.PNG',
    'http://127.0.0.1:54321/a.png',
    'http://[::1]/a.png',
    'https://cdn.exa',
    'https://cdn.example.com?size=2',
    'https://cdn.example.com/a@2x.png',
    `https://cdn.example.com/${'a'.repeat(1976)}`,
    `https://cdn.example.com/${'a'.repeat(1977)}`,
    '',
    'https://',
    'https:/cdn.example.com/a.png',
    'ftp://cdn.example.com/a.png',
    'data:image/png;base64,AAAA',
    '/logout',
    '//cdn.example.com/a.png',
    'https://someone@cdn.example.com/a.png',
    'https://cdn.example.com/a b.png',
    'https://cdn.example.com\\a.png',
    'https://cdn.example.com/a.png\n',
    ' https://cdn.example.com/a.png',
    'https://cdn.example.com:99999/a.png',
    'https://[cdn/a.png',
    'https://%/a.png',
  ])('asks for a picture only when the contract would publish its address: %j', (url) => {
    show(input([step({ blocks: [{ type: 'image', id: 'i', url, alt: '' }] })]));
    expect(body()).toEqual([httpUrlSchema.safeParse(url).success ? 'img.' : 'div.placeholder']);
  });

  it.each([
    'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    'https://youtube.com/watch?list=abc&v=M7lc1UVf-VE&t=1m2s',
    'https://m.youtube.com/watch?v=M7lc1UVf-VE#t=5',
    'https://youtu.be/M7lc1UVf-VE',
    'https://youtu.be/M7lc1UVf-VE/?si=abc',
    'https://www.youtube.com/embed/M7lc1UVf-VE',
    'https://youtube.com/shorts/M7lc1UVf-VE',
    'https://www.youtube.com/live/M7lc1UVf-VE',
    'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE',
    `https://youtu.be/M7lc1UVf-VE?${'a'.repeat(471)}`,
    `https://youtu.be/M7lc1UVf-VE?${'a'.repeat(472)}`,
    'https://example.com/?v=M7lc1UVf-VE',
    'https://example.com/embed/M7lc1UVf-VE',
    'https://www.youtube.com/embed/videoseries',
    'https://www.youtube.com/embed/videoseries?list=abc',
    'https://www.youtube.com/embed/live_stream?channel=abc',
    'https://www.youtube.com/watch?v=videoseries',
    'http://www.youtube.com/watch?v=M7lc1UVf-VE',
    'www.youtube.com/watch?v=M7lc1UVf-VE',
    'https://youtu.be/M7lc1UVf-VE extra',
    'https://youtu.be/M7lc1UVf-VEx',
    'https://youtu.be/M7lc',
    'https://m.youtube-nocookie.com/embed/M7lc1UVf-VE',
    'HTTPS://YOUTU.BE/M7lc1UVf-VE',
    '',
  ])('loads a video only when the contract would publish its address: %j', (url) => {
    show(input([step({ blocks: [video(url)] })]));
    expect(body()).toEqual([youtubeUrlSchema.safeParse(url).success ? 'iframe.video' : 'div.placeholder']);
  });

  it('loads no video for half a video address', () => {
    show(input([step({ blocks: [video('https://youtu.be/M7lc')] })]));
    expect(body()).toEqual(['div.placeholder']);
  });

  it('shows a finished picture and video, which cannot be clicked', () => {
    show(input([step({ blocks: [video(), { type: 'image', id: 'i', url: 'https://cdn.example.com/a.png', alt: '' }, { type: 'image', id: 'j', url: 'http://127.0.0.1:54321/a.png', alt: '' }] })]));
    expect(body()).toEqual(['iframe.video', 'img.', 'img.']);
    expect(find('iframe').hasAttribute('inert')).toBe(true);
  });

  it('keeps the video when something else changes', () => {
    const blocks = [heading('Hello'), video(), { type: 'text', id: 't', text: 'Text' } as Block];
    show(input([step({ blocks })]));
    const [card, frame, title, text] = [find('.card'), find('iframe'), find('h2'), find('p')];

    show(input([step({ blocks: [heading('Changed'), video(), blocks[2]!] })]));
    expect(find('h2').textContent).toBe('Changed');
    expect(find('h2')).not.toBe(title);
    expect(find('p')).toBe(text);
    expect(find('iframe')).toBe(frame);

    // Blocks added, removed and moved around it, and settings of the step.
    show(input([step({ blocks: [blocks[2]!, { type: 'divider', id: 'd' }, video()], size: 'large', dim: false, placement: 'left' })]));
    expect(body()).toEqual(['p.', 'hr.', 'iframe.video']);
    show(input([step({ blocks: [video(), blocks[2]!] })], { language: 'ar' }));
    expect(body()).toEqual(['iframe.video', 'p.']);
    expect(find('iframe')).toBe(frame);
    expect(find('iframe').title).toBe('فيديو');
    expect(find('.card')).toBe(card);
  });

  it('never moves a video that stays', () => {
    const two = [video(VIDEO, 'a'), video(`${VIDEO}?t=30`, 'b')];
    show(input([step({ blocks: [heading('Hello'), ...two] })]));
    const frames = [...root()!.querySelectorAll('iframe')];
    const taken = new MutationObserver(() => {});
    taken.observe(find('.body'), { childList: true });
    show(input([step({ blocks: [two[0]!, heading('Hello'), two[1]!] })]));
    const removed = taken.takeRecords().flatMap((record) => [...record.removedNodes]);
    expect(removed.filter((node) => node.nodeName === 'IFRAME')).toEqual([]);
    expect([...root()!.querySelectorAll('iframe')]).toEqual(frames);
    expect(body()).toEqual(['iframe.video', 'h2.', 'iframe.video']);
  });

  it('loads another video when the address changes', () => {
    show(input([step({ blocks: [video()] })]));
    const frame = find('iframe');
    show(input([step({ blocks: [video(`${VIDEO}?t=30`)] })]));
    expect(find('iframe')).not.toBe(frame);
    expect(find<HTMLIFrameElement>('iframe').src).toContain('start=30');
  });

  it('has a box for the element, and dims the page like the site', () => {
    const parts = () => [...find('.layer').children].map((part) => part.className.trim());
    show(input([step()]));
    expect(parts()).toEqual(['view', 'dim', 'card']);
    show(input([step({ dim: false })]));
    expect(parts()).toEqual(['view', 'card']);
    show(input([step({ placement: 'auto' })]));
    expect(parts()).toEqual(['view', 'stand-in', 'spot dark', 'card']);
    show(input([step({ element: { selectors: [{ kind: 'css', value: '#a' }], grade: 'stable' }, dim: false })]));
    expect(parts()).toEqual(['view', 'stand-in', 'spot', 'card']);
  });

  it('follows the theme, the language and the place of the step in the tour', () => {
    const steps = [step({ id: 'zero' }), step()];
    show(input(steps));
    const layer = find('.layer');
    expect(find('.back')).not.toBeNull();
    expect(find('.dots').getAttribute('aria-label')).toBe('Step 2 of 2');

    show(input(steps, { language: 'ar', theme: { ...theme, accentColor: '#ffffff', radius: 0 } }));
    expect(find('.layer')).toBe(layer);
    expect([layer.lang, layer.dir]).toEqual(['ar', 'rtl']);
    expect(layer.style.getPropertyValue('--fnara-color-accent')).toBe('#ffffff');
    expect(layer.style.getPropertyValue('--on-accent')).toBe('#000');
    expect(find('.close').getAttribute('aria-label')).toBe('إغلاق');

    show(input(steps, { stepId: 'zero' }));
    expect(root()!.querySelector('.back')).toBeNull();
  });

  it('takes away only what it drew', () => {
    show(input([step()]));
    const other = root()!.appendChild(Object.assign(document.createElement('div'), { className: 'layer' }));
    show(input([step()], { stepId: 'gone' }));
    expect([...root()!.querySelectorAll('.layer')]).toEqual([other]);
    document.getElementById(OVERLAY_ROOT_ID)!.remove();
  });

  it('waits for the page to have a body, then draws what it got last', async () => {
    const show = await freshShow();
    const missing = vi.spyOn(document, 'body', 'get').mockReturnValue(null as unknown as HTMLElement);
    show(input([step()]));
    show(input([step({ blocks: [heading('Last')] })]));
    missing.mockRestore();
    expect(root()).toBeUndefined();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(find('h2').textContent).toBe('Last');
  });

  it('does not draw what it got before the body over what it got later', async () => {
    const show = await freshShow();
    const missing = vi.spyOn(document, 'body', 'get').mockReturnValue(null as unknown as HTMLElement);
    show(input([step()]));
    missing.mockRestore();
    show(input([step({ blocks: [heading('Later')] })]));
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(find('h2').textContent).toBe('Later');
  });

  it('measures the text again after a change, also when no part has another size', () => {
    // jsdom has no layout: every part is as high as before, and the text needs what is said here.
    let needed = 100;
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => needed);
    show(input([step()]));
    expect(find('.body').style.maxHeight).toBe('100px');
    needed = 140;
    show(input([step({ blocks: [heading('Changed')] })]));
    expect(find('.body').style.maxHeight).toBe('140px');
  });

  it('shows nothing for a step that the flow does not have, and comes back', () => {
    show(input([step()]));
    show(input([step()], { stepId: 'gone' }));
    expect(document.getElementById(OVERLAY_ROOT_ID)).toBeNull();
    show(input([step()]));
    expect(find('h2').textContent).toBe('Hello');
  });
});
