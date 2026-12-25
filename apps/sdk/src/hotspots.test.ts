/** What hotspots report and remember. How they look and move is tested in a browser, in `apps/demo/tests/hotspots.spec.ts`. */
import type { ButtonAction, Hotspot, HotspotFlow, Release } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FlowEventInput } from './events.js';
import { findElement, waitForElement } from './finder.js';
import { playHotspots } from './hotspots.js';
import type { Playing, PlayerContext } from './players.js';

const spot = (id: string, more: Partial<Hotspot> = {}): Hotspot => ({
  id,
  element: { selectors: [{ kind: 'css', value: `#${id}` }], grade: 'stable' },
  style: 'dot',
  side: 'right',
  openOn: 'click',
  keepAfterOpen: false,
  blocks: [{ type: 'heading', id: 'title', text: `Tip ${id}` }],
  ...more,
});
const withButton = (action: ButtonAction): Partial<Hotspot> => ({ blocks: [{ type: 'button', id: 'go', label: 'Go', style: 'primary', action }] });

let events: FlowEventInput[];
let playing: Playing[];
const saveOpened = vi.fn();
const ended = vi.fn();
const startFlow = vi.fn();
let root: ShadowRoot;

function play(hotspots: Hotspot[], more: Partial<PlayerContext> = {}, targeting: Partial<HotspotFlow['targeting']> = {}): Playing {
  const flow = (fixture as Release).flows.find((f): f is HotspotFlow => f.type === 'hotspot')!;
  const result = playHotspots({ ...flow, targeting: { ...flow.targeting, ...targeting }, content: { hotspots } }, {
    release: fixture as Release,
    root() {
      const host = document.body.querySelector('#host') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'host' }));
      return (root = host.shadowRoot ?? host.attachShadow({ mode: 'open' }));
    },
    find: findElement,
    waitFor: waitForElement,
    emit: (event) => void events.push(event),
    startFlow,
    asked: false,
    steps: [],
    saveSteps: vi.fn(),
    opened: [],
    saveOpened,
    doneItems: () => [],
    itemClicked: vi.fn(),
    loadPanel: vi.fn(),
    articleViewed: vi.fn(),
    ended,
    ...more,
  })!;
  playing.push(result);
  return result;
}

const wait = (ms = 50) => vi.advanceTimersByTimeAsync(ms);
const beacons = () => [...root.querySelectorAll<HTMLButtonElement>('.beacon:not([hidden])')];
const names = () => beacons().map((b) => b.getAttribute('aria-label'));
const press = (label: string) => beacons().find((b) => b.getAttribute('aria-label') === label)!.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
const closeTip = () => root.querySelector<HTMLButtonElement>('.tip .close')!.click();
const summary = () => events.map((e) => ('hotspotId' in e ? `${e.type} ${e.hotspotId}` : 'stepId' in e ? `${e.type} ${e.stepId}` : e.type));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  events = [];
  playing = [];
  document.body.innerHTML = '<button id="a">A</button><button id="b">B</button>';
  // jsdom has no layout: everything is visible and in the window unless it is hidden here.
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.isConnected && !this.closest('[hidden]') ? [{}] : []) as unknown as DOMRectList;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 100, width: 50, height: 20 } as DOMRect);
});
afterEach(() => {
  for (const guide of playing) guide.stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

it('reports what was shown and opened, and that all were opened', async () => {
  play([spot('a'), spot('b')]);
  await wait();
  expect(names()).toEqual(['Tip a', 'Tip b']);
  press('Tip a');
  expect(saveOpened).toHaveBeenLastCalledWith(['a']);
  closeTip();
  expect(names()).toEqual(['Tip b']);
  press('Tip b');
  expect(summary()).toEqual(['guide_shown', 'hotspot_opened a', 'hotspot_opened b', 'guide_completed']);
  // The tip stays until it is closed, although the guide is complete.
  expect(ended).not.toHaveBeenCalled();
  expect(saveOpened).toHaveBeenLastCalledWith([]);
  closeTip();
  expect(ended).toHaveBeenCalledOnce();
  expect(document.querySelector('#host')).toBeNull();
});

it('keeps those that stay, and reports each only once', async () => {
  play([spot('a', { keepAfterOpen: true })]);
  await wait();
  press('Tip a');
  closeTip();
  press('Tip a');
  closeTip();
  expect(names()).toEqual(['Tip a']);
  expect(summary()).toEqual(['guide_shown', 'hotspot_opened a', 'guide_completed']);
  expect(ended).not.toHaveBeenCalled();
});

it('goes on after a page load, and starts over once all were opened', async () => {
  const first = play([spot('a'), spot('b')], { opened: ['a', 'gone'] });
  await wait();
  expect(names()).toEqual(['Tip b']);
  press('Tip b');
  expect(summary()).toContain('guide_completed');
  first.stop();
  play([spot('a'), spot('b')], { opened: ['a', 'b'] });
  await wait();
  expect(names()).toEqual(['Tip a', 'Tip b']);
});

it('completes when another tab opened the rest', async () => {
  const stored: string[] = [];
  play([spot('a'), spot('b')], { opened: stored });
  await wait();
  // Opened in another tab, after this one showed the guide.
  stored.push('a');
  press('Tip b');
  expect(summary()).toContain('guide_completed');
  expect(saveOpened).toHaveBeenLastCalledWith([]);
});

it('completes with the next click when all were opened already', async () => {
  play([spot('a'), spot('b')], { opened: ['a', 'b'] });
  await wait();
  press('Tip a');
  expect(summary()).toContain('guide_completed');
});

it.each([
  ['done', { type: 'done' }, 'guide_completed'],
  ['close', { type: 'close' }, 'guide_dismissed'],
  ['start_flow', { type: 'start_flow', flowId: 'x' }, 'guide_dismissed'],
] as [string, ButtonAction, string][])('ends with a %s button', async (_, action, event) => {
  play([spot('a', withButton(action)), spot('b')]);
  await wait();
  press('Show tip');
  [...root.querySelectorAll('button')].find((b) => b.textContent === 'Go')!.click();
  expect(summary().at(-1)).toBe(event);
  expect(ended).toHaveBeenCalledOnce();
  expect(startFlow).toHaveBeenCalledTimes(action.type === 'start_flow' ? 1 : 0);
});

it('is not shown without an element. It shows when one comes, and goes with it', async () => {
  document.body.innerHTML = '';
  play([spot('a')]);
  await wait(1000);
  expect(events).toEqual([]);
  document.body.insertAdjacentHTML('beforeend', '<button id="a">A</button>');
  await wait(500);
  expect(names()).toEqual(['Tip a']);
  document.querySelector('#a')!.remove();
  await wait(500);
  expect(names()).toEqual([]);
  // It was there, so it is not lost.
  await wait(20_000);
  expect(summary()).toEqual(['guide_shown']);
});

it('says once that an element was not there', async () => {
  play([spot('a'), spot('missing')]);
  await wait(14_000);
  expect(summary()).toEqual(['guide_shown']);
  await wait(30_000);
  expect(summary()).toEqual(['guide_shown', 'guide_lost missing']);
});

it('leaves a new page to the rules, unless something else started it', async () => {
  play([spot('a')]).onRoute!();
  expect(ended).toHaveBeenCalledOnce();
  for (const guide of [play([spot('a')], { asked: true }), play([spot('a')], {}, { trigger: { type: 'event', name: 'x' } })]) {
    await wait();
    guide.onRoute!();
    expect(names().length).toBeGreaterThan(0);
  }
  expect(ended).toHaveBeenCalledOnce();
  expect(summary()).not.toContain('guide_dismissed');
});

it('an error of its own takes everything off the page', async () => {
  play([spot('a')], { find: () => { throw new Error('broken'); } });
  await wait();
  expect(document.querySelector('#host')).toBeNull();
  expect(ended).toHaveBeenCalledOnce();
});
