/** What the preview draws and leaves alone. How it looks next to the player is tested in `apps/demo/tests/preview.spec.ts`. */
import type { Block, PreviewInput, Release, TourStep } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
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

const root = () => document.getElementById(OVERLAY_ROOT_ID)?.shadowRoot;
const find = <E extends Element = HTMLElement>(selector: string) => root()!.querySelector<E>(selector)!;
const body = () => [...find('.body').children].map((part) => `${part.tagName.toLowerCase()}.${part.className}`);

afterEach(() => {
  // A step that does not exist clears the preview.
  show(input([]));
  vi.restoreAllMocks();
});

describe('the preview', () => {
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

  it('does nothing when a button is pressed', () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const actions = [{ type: 'next' }, { type: 'done' }, { type: 'close' }, { type: 'open_page', url: '/settings', newTab: false }] as const;
    const blocks: Block[] = actions.map((action) => ({ type: 'button', id: action.type, label: action.type, style: 'primary', action }));
    show(input([step({ blocks })]));
    const before = root()!.innerHTML;
    for (const button of root()!.querySelectorAll('button')) button.click();
    expect(root()!.innerHTML).toBe(before);
    expect(location.pathname).toBe('/home');
    expect(open).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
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

  it.each(['', 'h', 'https://', 'https://cdn.exa', 'www.youtube.com'])('loads nothing for the address %j', (url) => {
    show(input([step({ blocks: [video(url), { type: 'image', id: 'i', url, alt: 'A list' }] })]));
    expect(body()).toEqual(['div.placeholder', 'div.placeholder']);
    expect([...find('.body').children].map((part) => part.textContent)).toEqual(['Video', 'A list']);
  });

  it('loads no video for half a video address', () => {
    show(input([step({ blocks: [video('https://youtu.be/M7lc')] })]));
    expect(body()).toEqual(['div.placeholder']);
  });

  it('shows a finished picture and video, which cannot be clicked', () => {
    show(input([step({ blocks: [video(), { type: 'image', id: 'i', url: 'https://cdn.example.com/a.png', alt: '' }, { type: 'image', id: 'j', url: '/a.png', alt: '' }] })]));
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

  it('shows nothing for a step that the flow does not have, and comes back', () => {
    show(input([step()]));
    show(input([step()], { stepId: 'gone' }));
    expect(document.getElementById(OVERLAY_ROOT_ID)).toBeNull();
    show(input([step()]));
    expect(find('h2').textContent).toBe('Hello');
  });
});
