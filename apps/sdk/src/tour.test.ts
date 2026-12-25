/** What a tour reports and remembers. How it looks and moves is tested in a browser, in `apps/demo/tests/tour.spec.ts`. */
import type { ButtonAction, ElementTarget, Release, TourFlow, TourStep } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlowEventInput } from './events.js';
import { findElement, waitForElement } from './finder.js';
import type { Playing, PlayerContext } from './players.js';
import { playTour } from './tour.js';

const css = (value: string): ElementTarget => ({ selectors: [{ kind: 'css', value }], grade: 'stable' });
const act = (action: ButtonAction) => [{ type: 'button' as const, id: 'go', label: 'Go', style: 'primary' as const, action }];

function step(id: string, more: Partial<TourStep> = {}): TourStep {
  return { id, blocks: act({ type: 'next' }), placement: 'center', size: 'small', dim: true, advance: { type: 'button' }, onMissing: 'skip', ...more };
}

let events: FlowEventInput[];
let playing: (Playing | undefined)[];
const saveSteps = vi.fn();
const ended = vi.fn();
const startFlow = vi.fn();
let root: ShadowRoot;

function play(steps: TourStep[], more: Partial<PlayerContext> = {}): Playing | undefined {
  const tour = (fixture as Release).flows.find((f): f is TourFlow => f.type === 'tour')!;
  const flow = { ...tour, content: { ...tour.content, steps } };
  const context: PlayerContext = {
    release: fixture as Release,
    root() {
      const host = document.body.querySelector('#host') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'host' }));
      return (root = host.shadowRoot ?? host.attachShadow({ mode: 'open' }));
    },
    find: findElement,
    waitFor: waitForElement,
    emit: (event) => void events.push(event),
    startFlow,
    asked: true,
    steps: [],
    saveSteps,
    opened: [],
    saveOpened: vi.fn(),
    doneItems: () => [],
    itemClicked: vi.fn(),
    loadPanel: vi.fn(),
    articleViewed: vi.fn(),
    ended,
    ...more,
  };
  const result = playTour(flow, context);
  playing.push(result);
  return result;
}

const wait = (ms = 150) => vi.advanceTimersByTimeAsync(ms);
const click = (label = 'Go') => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
const summary = () => events.map((event) => ('stepId' in event ? `${event.type} ${event.stepId}` : event.type));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  events = [];
  playing = [];
  // jsdom has no layout: everything is visible unless it is hidden here.
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.isConnected && !this.closest('[hidden]') ? [{}] : []) as unknown as DOMRectList;
  });
});
afterEach(() => {
  for (const tour of playing) tour?.stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('a step without blocks', () => {
  const dialogs = () => root.querySelectorAll('dialog').length;

  it('ends the tour, with nothing shown and nothing reported', async () => {
    play([step('one', { blocks: [] }), step('two')]);
    await wait();
    expect(events).toEqual([]);
    expect(saveSteps).not.toHaveBeenCalled();
    expect(ended).toHaveBeenCalledOnce();
    expect(dialogs()).toBe(0);
  });

  it('ends a tour that is under way, without counting it as finished or dismissed', async () => {
    play([step('one'), step('two', { blocks: [] })]);
    await wait();
    click();
    await wait();
    expect(summary()).toEqual(['guide_shown', 'step_viewed one']);
    expect(ended).toHaveBeenCalledOnce();
    expect(dialogs()).toBe(0);
  });
});

describe('a tour reports', () => {
  it('that it was shown, each step, and that it was completed', async () => {
    play([step('one'), step('two')]);
    expect(events).toEqual([]);
    await wait();
    expect(summary()).toEqual(['guide_shown', 'step_viewed one']);
    click();
    await wait();
    click();
    expect(summary()).toEqual(['guide_shown', 'step_viewed one', 'step_viewed two', 'guide_completed']);
    expect(ended).toHaveBeenCalledOnce();
    expect(document.querySelector('#host')).toBeNull();
  });

  it.each<[string, ButtonAction, string]>([
    ['a done button', { type: 'done' }, 'guide_completed'],
    ['a close button', { type: 'close' }, 'guide_dismissed one'],
    ['a button that starts another guide', { type: 'start_flow', flowId: 'other' }, 'guide_dismissed one'],
  ])('how it ended: %s', async (_, action, last) => {
    play([step('one', { blocks: act(action) }), step('two')]);
    await wait();
    click();
    expect(summary().slice(2)).toEqual([last]);
    expect(saveSteps).toHaveBeenLastCalledWith([], false);
    expect(startFlow.mock.calls).toEqual(action.type === 'start_flow' ? [['other']] : []);
  });

  it('Escape as dismissed, unless the page used the key', async () => {
    play([step('one')]);
    await wait();
    const press = (used: boolean) => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      if (used) event.preventDefault();
      document.body.dispatchEvent(event);
    };
    press(true);
    expect(ended).not.toHaveBeenCalled();
    press(false);
    expect(summary().slice(2)).toEqual(['guide_dismissed one']);
  });

  it('a missing element as lost. When that was the last step, the tour is not completed', async () => {
    play([step('one'), step('two', { element: css('#gone') })]);
    await wait();
    click();
    await wait();
    expect(summary().slice(2)).toEqual(['guide_lost two']);
    expect(ended).toHaveBeenCalledOnce();
    expect(saveSteps).toHaveBeenLastCalledWith(['one', 'two'], false);
  });

  it('nothing as shown when no step could show', async () => {
    play([step('one', { element: css('#gone') })]);
    await wait(1500);
    expect(summary()).toEqual(['guide_lost one']);
  });

  it('completed when `skipWhen` skips the last step', async () => {
    play([step('one'), step('two', { skipWhen: { is: 'absent', element: css('#gone') } })]);
    await wait();
    click();
    await wait();
    expect(summary().slice(2)).toEqual(['guide_completed']);
  });
});

describe('a tour that goes on after a page load', () => {
  it('opens the step it was on, and is not shown a second time', async () => {
    play([step('one'), step('two'), step('three')], { asked: false, steps: ['one', 'gone', 'two'] });
    await wait();
    expect(summary()).toEqual(['step_viewed two']);
    click('Back');
    await wait();
    expect(summary()).toEqual(['step_viewed two', 'step_viewed one']);
  });

  it('saves the next step while the click is still running, before the page can go away', async () => {
    document.body.innerHTML = '<a id="link">Next page</a>';
    play([step('one', { element: css('#link'), advance: { type: 'click' } }), step('two')]);
    await wait();
    document.querySelector('a')!.addEventListener('click', () => expect(saveSteps).toHaveBeenLastCalledWith(['one', 'two'], true));
    document.querySelector('a')!.click();
    expect.assertions(1);
  });
});

describe('two tours', () => {
  it('are not on the page together: one that starts by itself waits, one that was asked for takes over', async () => {
    play([step('one')], { asked: false });
    await wait();
    expect(play([step('two')], { asked: false })).toBeUndefined();
    play([step('three')]);
    await wait();
    expect(summary()).toEqual(['guide_shown', 'step_viewed one', 'guide_dismissed one', 'guide_shown', 'step_viewed three']);
    expect(root.querySelectorAll('dialog')).toHaveLength(1);
  });
});

describe('an error', () => {
  it('while a step opens leaves nothing on the page', async () => {
    const find = () => {
      throw new Error('SDK bug');
    };
    play([step('one', { element: css('p'), reveal: { action: 'click', element: css('p') } })], { find });
    await wait();
    expect(ended).toHaveBeenCalledOnce();
    expect(document.querySelector('#host')).toBeNull();
  });

  it('while following the element leaves nothing on the page', async () => {
    document.body.innerHTML = '<p>Text</p>';
    play([step('one', { element: css('p') })]);
    await wait();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => {
      throw new Error('SDK bug');
    });
    await wait();
    expect(ended).toHaveBeenCalledOnce();
    expect(document.querySelector('#host')).toBeNull();
  });
});

it('gives up on a site that removes the tour again and again', async () => {
  play([step('one'), step('two')]);
  const site = setInterval(() => document.querySelector('#host')?.remove(), 20);
  await wait(2000);
  clearInterval(site);
  expect(ended).toHaveBeenCalledOnce();
  expect(summary()).toEqual(['guide_shown', 'step_viewed one']);
  expect(saveSteps).toHaveBeenLastCalledWith(['one'], false);
});

it('a button never runs a script that came with the guide', async () => {
  vi.stubGlobal('open', vi.fn());
  play([step('one', { blocks: act({ type: 'open_page', url: 'javascript:alert(1)', newTab: true }) })]);
  await wait();
  click();
  expect(open).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
