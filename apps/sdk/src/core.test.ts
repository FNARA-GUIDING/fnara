import type { ElementTarget } from '@fnara/contracts';
import pointer from '@fnara/contracts/fixtures/pointer.json';
import fixture from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { createCore, type Core } from './core.js';
import { findElement, waitForElement } from './finder.js';
import { createOpened } from './opened.js';
import type { Player, PlayerContext } from './players.js';
import type { ChooseFlows } from './targeting.js';
import { fakeFetch } from './testing/fake-fetch.js';

const POINTER = 'https://cdn.example.com/demo.json';
const API = 'https://api.example.com';
const TOUR = 'welcome-tour';

/** Without delays. `rules.test.ts` has the tests about them. */
const release = structuredClone(fixture);
for (const flow of release.flows) flow.targeting.delaySeconds = 0;

const { pushState, replaceState } = history;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const chooseFlows = vi.fn<ChooseFlows>();
const player = vi.fn<Player>();
const loadPlayer = vi.fn();
const stop = vi.fn();
const onRoute = vi.fn();
let requests: string[];
let added: MockInstance<typeof addEventListener>;
/** Errors that got out of the SDK. */
const escaped = vi.fn();

const create = (): Core =>
  createCore({ projectKey: 'demo', pointerUrl: POINTER, apiUrl: API }, { chooseFlows, loadPlayer, findElement, waitForElement });
const context = (): PlayerContext => player.mock.calls[0]![1];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/home');
  vi.resetAllMocks();
  chooseFlows.mockReturnValue([]);
  loadPlayer.mockResolvedValue(player);
  player.mockReturnValue({ stop, onRoute });
  const { fetch, calls } = fakeFetch({ [POINTER]: pointer, [pointer.url]: release });
  requests = calls;
  vi.stubGlobal('fetch', fetch);
  addEventListener('error', escaped);
  addEventListener('unhandledrejection', escaped);
  added = vi.spyOn(globalThis, 'addEventListener');
});
afterEach(() => {
  // A core lives as long as its page. The ones of earlier tests must not come back too.
  for (const [type, listener] of added.mock.calls) if (/^page(hide|show)$/.test(type)) removeEventListener(type, listener as EventListener);
  added.mockRestore();
  Object.assign(history, { pushState, replaceState });
  removeEventListener('error', escaped);
  removeEventListener('unhandledrejection', escaped);
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('core', () => {
  it('runs from the fixture release and asks the API nothing', async () => {
    chooseFlows.mockImplementation((r) => r.flows.filter((f) => f.id === TOUR));
    const core = create();
    core.identify('u1', { plan: 'pro' });
    core.track('project_created');
    history.pushState(null, '', '/projects');
    await settle();
    expect(player).toHaveBeenCalledExactlyOnceWith(release.flows.find((f) => f.id === TOUR), expect.anything());
    // `identify` goes to the API (#22). What to show still comes from the release alone.
    expect(requests.filter((url) => !url.startsWith(API))).toEqual([POINTER, pointer.url]);
    expect(requests.filter((url) => url.startsWith(API))).toEqual([`${API}/sdk/identify`]);
  });

  it('chooses again on every page change, identify and event', async () => {
    const core = create();
    await settle();
    core.identify('u1', { plan: 'pro' });
    core.track('project_created');
    core.page();
    await settle();
    history.pushState(null, '', '/projects');
    await settle();
    const url = 'https://app.example.com/home';
    const traits = { plan: 'pro' };
    expect(chooseFlows.mock.calls.map(([, { cause, url, traits }]) => ({ cause, url, traits }))).toEqual([
      { cause: { type: 'page_load' }, url, traits: {} },
      { cause: { type: 'identify' }, url, traits },
      { cause: { type: 'event', name: 'project_created' }, url, traits },
      { cause: { type: 'page_load' }, url, traits },
      { cause: { type: 'page_load' }, url: 'https://app.example.com/projects', traits },
    ]);
  });

  it('starts a flow by id, once while it is on the page', async () => {
    const core = create();
    core.start(TOUR);
    core.start(TOUR);
    core.start('no-such-flow');
    await settle();
    expect(player).toHaveBeenCalledOnce();
    context().ended();
    core.start(TOUR);
    await settle();
    expect(player).toHaveBeenCalledTimes(2);
  });

  it('gives a player what it needs', async () => {
    const core = create();
    core.start(TOUR);
    await settle();
    expect(context().root().host.id).toBe('fnara-overlay-root');
    context().emit({ type: 'step_viewed', stepId: 'hello' });
    expect(core.events.entries.map((e) => e.event)).toEqual([
      expect.objectContaining({ type: 'step_viewed', stepId: 'hello', flowId: TOUR, release: 12 }),
    ]);
    context().startFlow('quarterly-nps');
    await settle();
    expect(loadPlayer.mock.calls.map(([type]) => type)).toEqual(['tour', 'survey']);
    history.pushState(null, '', '/projects');
    await settle();
    expect(onRoute).toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });

  it('lets a player find an element, and wait for one that comes late', async () => {
    const target: ElementTarget = { selectors: [{ kind: 'testid', value: 'new-project' }], grade: 'stable' };
    create().start(TOUR);
    await settle();
    expect(context().find(target)).toBeNull();
    const waiting = context().waitFor(target);
    const button = document.createElement('button');
    button.dataset.testid = 'new-project';
    document.body.append(button);
    expect(await waiting).toEqual({ element: button, grade: 'stable' });
    expect(context().find(target)).toBe(button);
    document.body.append(button.cloneNode());
    expect(context().find(target)).toBeNull();
  });

  it('puts nothing on the page when no flow is shown', async () => {
    create();
    await settle();
    expect(chooseFlows).toHaveBeenCalled();
    expect(document.body.innerHTML).toBe('');
  });

  it('records valid host events only', () => {
    const core = create();
    for (const name of ['ok', '', ' ', 'x'.repeat(101), undefined, {}]) core.track(name as string);
    expect(core.events.entries.map((e) => e.event)).toEqual([expect.objectContaining({ type: 'custom', name: 'ok' })]);
  });

  it('removes the guides when the person signs out or changes, not when they sign in', async () => {
    const core = create();
    core.start(TOUR);
    await settle();
    core.identify('u1');
    expect(stop).not.toHaveBeenCalled();
    core.identify('u2');
    expect(stop).toHaveBeenCalledOnce();
    core.start(TOUR);
    await settle();
    core.reset();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(core.person.current().type).toBe('anonymous');
  });

  it.each<[string, (core: Core) => void]>([
    ['reset', (core) => core.reset()],
    ['another person', (core) => void core.identify('u2')],
  ])('ignores what a guide of the person before still says after %s', async (_, leave) => {
    const core = create();
    core.identify('u1');
    core.start(TOUR);
    await settle();
    const { emit, startFlow, saveSteps } = context();
    emit({ type: 'guide_shown' });
    leave(core);
    emit({ type: 'guide_completed' });
    startFlow('quarterly-nps');
    saveSteps(['hello'], true);
    await settle();
    expect(core.events.entries.map(({ person, event }) => [person.id, event.type])).toEqual([['u1', 'guide_shown']]);
    expect(loadPlayer).toHaveBeenCalledOnce();
    expect(sessionStorage).toHaveLength(0);
  });

  it('gives a player the hotspots that another tab opened in the meantime', async () => {
    const core = create();
    core.start(TOUR);
    await settle();
    createOpened('demo').save(TOUR, ['filter']);
    expect(context().opened).toEqual(['filter']);
  });

  it('remembers opened hotspots over a page load, until someone else signs in or the person is forgotten', async () => {
    const openedNow = async (core: Core) => {
      player.mockClear();
      core.start(TOUR);
      await settle();
      return context().opened;
    };
    const first = create();
    first.identify('u1');
    expect(await openedNow(first)).toEqual([]);
    context().saveOpened(['filter']);

    const second = create();
    expect(await openedNow(second)).toEqual(['filter']);
    const { saveOpened } = context();
    second.identify('u2');
    // A guide of the person before.
    saveOpened(['filter']);
    expect(await openedNow(second)).toEqual([]);
    context().saveOpened(['sync']);
    second.reset();
    expect(await openedNow(second)).toEqual([]);
  });

  it('goes on with an open tour after a page load, until someone else signs in', async () => {
    const first = create();
    first.identify('u1');
    first.start(TOUR);
    await settle();
    expect(context()).toMatchObject({ asked: true, steps: [] });
    context().saveSteps(['hello', 'create'], true);

    player.mockClear();
    const second = create();
    await settle();
    expect(player).toHaveBeenCalledOnce();
    expect(context()).toMatchObject({ asked: false, steps: ['hello', 'create'] });
    second.identify('u1');
    expect(stop).not.toHaveBeenCalled();
    second.identify('u2');
    expect(stop).toHaveBeenCalledOnce();

    context().saveSteps(['hello'], true);
    player.mockClear();
    create();
    await settle();
    expect(player).not.toHaveBeenCalled();
  });

  it('stops a tour that went on when this browser last knew someone else', async () => {
    const first = create();
    first.identify('u1');
    first.start(TOUR);
    await settle();
    context().saveSteps(['hello'], true);
    const second = create();
    await settle();
    expect(player).toHaveBeenCalledTimes(2);
    second.identify('u2');
    expect(stop).toHaveBeenCalledOnce();
    expect(sessionStorage).toHaveLength(0);
  });

  it('does not bring back a tour that got lost, that is over, or that is half an hour old', async () => {
    const again = async () => {
      player.mockClear();
      create();
      await settle();
      return player.mock.calls.length;
    };
    create().start(TOUR);
    await settle();
    const { saveSteps } = context();
    saveSteps(['hello'], false);
    expect(await again()).toBe(0);
    saveSteps([], false);
    expect(await again()).toBe(0);
    vi.spyOn(Date, 'now').mockReturnValueOnce(Date.now() - 31 * 60_000);
    saveSteps(['hello'], true);
    expect(await again()).toBe(0);
    saveSteps(['hello'], true);
    expect(await again()).toBe(1);
  });

  it('starts where the tour got lost when its rules choose it, and at the first step when someone asks for it', async () => {
    const core = create();
    core.start(TOUR);
    await settle();
    context().saveSteps(['hello', 'create'], false);
    context().ended();
    chooseFlows.mockImplementation((r) => r.flows.filter((f) => f.id === TOUR));
    core.page();
    await settle();
    expect(player.mock.calls[1]![1].steps).toEqual(['hello', 'create']);
    player.mock.calls[1]![1].ended();
    core.start(TOUR);
    await settle();
    expect(player.mock.calls[2]![1].steps).toEqual([]);
  });

  it.each<[string, ((saveSteps: PlayerContext['saveSteps']) => void), string[] | undefined]>([
    ['is over', (saveSteps) => saveSteps([], false), undefined],
    ['got further', (saveSteps) => saveSteps(['hello', 'create', 'name'], true), ['hello', 'create', 'name']],
  ])('a page that the browser kept and brings back drops its old tour, which meanwhile %s', async (_, meanwhile, steps) => {
    const core = create();
    core.start(TOUR);
    await settle();
    const { saveSteps, emit } = context();
    emit({ type: 'guide_shown' });
    saveSteps(['hello', 'create'], true);
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    expect(stop).toHaveBeenCalledOnce();
    // What another page did.
    meanwhile(saveSteps);
    player.mockClear();
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await settle();
    expect(player.mock.calls.map(([, { steps }]) => steps)).toEqual(steps ? [steps] : []);
    expect(core.events.entries).toHaveLength(1);
  });

  it('loads a page that comes back again when this tab has a studio session by now', async () => {
    const reload = vi.fn();
    create().start(TOUR);
    await settle();
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    // A later page of this tab, opened by a studio link.
    sessionStorage.setItem('fnara:demo:studio', 'secret');
    vi.stubGlobal('location', { href: location.href, reload });
    player.mockClear();
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await settle();
    expect(reload).toHaveBeenCalledOnce();
    expect(player).not.toHaveBeenCalled();
  });

  it('the first `pageshow` of a page changes nothing', async () => {
    create().start(TOUR);
    await settle();
    dispatchEvent(new PageTransitionEvent('pageshow'));
    expect(stop).not.toHaveBeenCalled();
  });

  it('does not show a guide that was still loading at reset', async () => {
    let loaded: (player: Player) => void = () => {};
    loadPlayer.mockReturnValue(new Promise((resolve) => (loaded = resolve)));
    const core = create();
    core.start(TOUR);
    await settle();
    expect(loadPlayer).toHaveBeenCalled();
    core.reset();
    loaded(player);
    await settle();
    expect(player).not.toHaveBeenCalled();

    const early = create();
    early.start(TOUR);
    early.reset();
    await settle();
    expect(loadPlayer).toHaveBeenCalledOnce();
  });

  it.each<[string, (core: Core) => void]>([
    ['reset', (core) => core.reset()],
    ['another person', (core) => void core.identify('u2')],
  ])('forgets what was asked before the release came at %s, but not the page load', async (_, leave) => {
    const core = create();
    core.identify('u1', { plan: 'pro' });
    core.track('project_created');
    core.start(TOUR);
    leave(core);
    await settle();
    expect(player).not.toHaveBeenCalled();
    const situations = chooseFlows.mock.calls.map(([, situation]) => situation);
    expect(situations).toContainEqual(
      expect.objectContaining({ cause: { type: 'page_load' }, url: 'https://app.example.com/home', traits: {} }),
    );
    expect(situations.map(({ cause }) => cause.type)).not.toContain('event');
  });

  it('still starts when the page froze its history', async () => {
    vi.spyOn(globalThis, 'history', 'get').mockReturnValue(Object.freeze({ pushState, replaceState }) as unknown as History);
    create();
    await settle();
    vi.restoreAllMocks();
    expect(chooseFlows).toHaveBeenCalled();
  });
});

describe('an error inside the SDK', () => {
  const boom = () => {
    throw new Error('SDK bug');
  };

  it.each<[string, () => void]>([
    ['choosing flows', () => chooseFlows.mockImplementation(boom)],
    ['loading a player', () => loadPlayer.mockRejectedValue(new Error('SDK bug'))],
    ['a player', () => player.mockImplementation(boom)],
    ['a player on a page change', () => onRoute.mockImplementation(boom)],
  ])('in %s stays inside, and the page goes on', async (_, breakIt) => {
    chooseFlows.mockImplementation((r) => r.flows.filter((f) => f.id === TOUR));
    breakIt();
    create();
    await settle();
    history.pushState({ host: true }, '', '/projects');
    await settle();
    expect(history.state).toEqual({ host: true });
    expect(location.pathname).toBe('/projects');
    expect(chooseFlows).toHaveBeenCalledTimes(2);
    expect(escaped).not.toHaveBeenCalled();
  });

  it('in one guide does not keep another from showing', async () => {
    chooseFlows.mockImplementation((r) => r.flows.slice(0, 2));
    player.mockImplementationOnce(boom);
    create();
    await settle();
    expect(player).toHaveBeenCalledTimes(2);
  });

  it('while removing a guide does not keep the others on the page', async () => {
    chooseFlows.mockImplementation((r) => r.flows.slice(0, 2));
    stop.mockImplementationOnce(boom);
    const core = create();
    await settle();
    core.reset();
    expect(stop).toHaveBeenCalledTimes(2);
  });
});
