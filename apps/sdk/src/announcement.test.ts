/** What announcements report. How they look and move the page is tested in a browser, in `apps/demo/tests/announcement.spec.ts`. */
import type { AnnouncementContent, AnnouncementFlow, Block, ButtonAction, Release } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { BANNER_ROOT_ID, ensureShadowRoot, OVERLAY_ROOT_ID } from '@fnara/ui-primitives';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { playAnnouncement } from './announcement.js';
import type { FlowEventInput } from './events.js';
import { findElement, waitForElement } from './finder.js';
import type { Playing, PlayerContext } from './players.js';

const heading: Block = { type: 'heading', id: 'title', text: 'News' };
const go = (action: ButtonAction): Block => ({ type: 'button', id: 'go', label: 'Go', style: 'primary', action });
const modal = (...blocks: Block[]): AnnouncementContent => ({ format: 'modal', size: 'small', dismissible: true, blocks: [heading, ...blocks] });
const banner = (...blocks: Block[]): AnnouncementContent => ({ format: 'banner', position: 'top', mode: 'push', color: 'info', dismissible: true, blocks: [heading, ...blocks] });

let events: FlowEventInput[];
let playing: Playing[];
const ended = vi.fn();
const startFlow = vi.fn();

function play(content: AnnouncementContent, more: Partial<PlayerContext> = {}, targeting: Partial<AnnouncementFlow['targeting']> = {}): Playing | undefined {
  const flow = (fixture as Release).flows.find((f): f is AnnouncementFlow => f.type === 'announcement')!;
  const rest = { ...flow.targeting };
  delete rest.startsAt;
  delete rest.endsAt;
  const result = playAnnouncement({ ...flow, targeting: { ...rest, ...targeting }, content }, {
    release: fixture as Release,
    root: () => ensureShadowRoot(OVERLAY_ROOT_ID),
    find: findElement,
    waitFor: waitForElement,
    emit: (event) => void events.push(event),
    startFlow,
    asked: false,
    steps: [],
    saveSteps: vi.fn(),
    opened: [],
    saveOpened: vi.fn(),
    doneItems: () => [],
    itemClicked: vi.fn(),
    loadPanel: vi.fn(),
    articleViewed: vi.fn(),
    ended,
    ...more,
  });
  if (result) playing.push(result);
  return result;
}

const types = () => events.map((event) => event.type);
const roots = () => [OVERLAY_ROOT_ID, BANNER_ROOT_ID].flatMap((id) => document.getElementById(id) ?? []);
const click = (name: string) =>
  roots()
    .flatMap((host) => [...host.shadowRoot!.querySelectorAll('button')])
    .find((button) => (button.getAttribute('aria-label') ?? button.textContent) === name)!
    .click();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime('2026-06-15T12:00:00Z');
  vi.clearAllMocks();
  events = [];
  playing = [];
  document.body.innerHTML = '<button id="site">Site</button>';
});
afterEach(() => {
  for (const guide of playing) guide.stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

for (const [name, content] of [['message', modal], ['banner', banner]] as const) {
  it.each([
    ['done', { type: 'done' }, 'guide_completed'],
    ['close', { type: 'close' }, 'guide_dismissed'],
    ['start_flow', { type: 'start_flow', flowId: 'x' }, 'guide_dismissed'],
  ] as [string, ButtonAction, string][])(`a ${name} ends with a %s button, and leaves nothing`, (_, action, event) => {
    play(content(go(action)));
    click('Go');
    expect(types()).toEqual(['guide_shown', event]);
    expect(ended).toHaveBeenCalledOnce();
    expect(startFlow).toHaveBeenCalledTimes(action.type === 'start_flow' ? 1 : 0);
    expect(roots()).toEqual([]);
    expect(document.documentElement.hasAttribute('style')).toBe(false);
  });

  it(`a ${name} goes away at its end date, which the person did not do`, async () => {
    play(content(), {}, { endsAt: '2026-06-15T12:01:00Z' });
    await vi.advanceTimersByTimeAsync(59_000);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(types()).toEqual(['guide_shown']);
    expect(ended).toHaveBeenCalledOnce();
    expect(roots()).toEqual([]);
  });

  it(`a ${name} that someone asked for after its end date stays`, async () => {
    play(content(), { asked: true }, { endsAt: '2026-06-01T00:00:00Z' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(ended).not.toHaveBeenCalled();
  });

  it(`a ${name} comes back when the site replaces the page, but does not fight for ever`, async () => {
    play(content());
    document.body.innerHTML = '';
    await vi.advanceTimersByTimeAsync(400);
    expect(roots()).toHaveLength(1);
    for (let i = 0; i < 20; i++) {
      document.body.innerHTML = '';
      await vi.advanceTimersByTimeAsync(400);
    }
    expect(ended).toHaveBeenCalledOnce();
    expect(types()).toEqual(['guide_shown']);
  });
}

it('opens a page: the message is read then, the banner stays', () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const action: ButtonAction = { type: 'open_page', url: 'https://example.com', newTab: true };
  play(banner(go(action)));
  click('Go');
  expect(types()).toEqual(['guide_shown']);
  playing[0]!.stop();
  play(modal(go(action)));
  click('Go');
  expect(types()).toEqual(['guide_shown', 'guide_shown', 'guide_dismissed']);
  expect(open).toHaveBeenCalledTimes(2);
});

it('has one message and one banner at each edge. One that was asked for takes over', () => {
  expect(play(modal())).toBeDefined();
  expect(play(modal())).toBeUndefined();
  expect(play(banner())).toBeDefined();
  expect(play(banner())).toBeUndefined();
  expect(play({ ...banner(), position: 'bottom' } as AnnouncementContent)).toBeDefined();
  expect(types()).toEqual(['guide_shown', 'guide_shown', 'guide_shown']);
  expect(play(modal(), { asked: true })).toBeDefined();
  expect(types().slice(3)).toEqual(['guide_dismissed', 'guide_shown']);
});

it('leaves a new page to the rules, unless something else started it', () => {
  play(banner())!.onRoute!();
  expect(ended).toHaveBeenCalledOnce();
  play(banner(), { asked: true })!.onRoute!();
  expect(ended).toHaveBeenCalledOnce();
  expect(types()).not.toContain('guide_dismissed');
});
