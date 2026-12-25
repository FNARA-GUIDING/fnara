import type { Flow, Release } from '@fnara/contracts';
import type { Cause, Situation } from '@fnara/targeting';
import { OVERLAY_ROOT_ID, ensureShadowRoot } from '@fnara/ui-primitives';
import { createApi } from './api.js';
import { watchChecklists } from './checklist-items.js';
import { createEventQueue, type FlowEventInput } from './events.js';
import { loadScript } from './files.js';
import { findElement, waitForElement } from './finder.js';
import { guard } from './guard.js';
import { createIdentity } from './identify.js';
import { createOutbox } from './outbox.js';
import { createOpened } from './opened.js';
import { createPersonStore, type IdentifyOptions } from './person.js';
import { loadPanel, loadPlayer, preloadPlayer, type Playing, type PlayerContext } from './players.js';
import { createPlaceInTour } from './place-in-tour.js';
import { createProgressStore } from './progress.js';
import { loadRelease } from './release.js';
import { watchRoute } from './route.js';
import { createSender } from './sender.js';
import { hasStudioSession } from './studio-link.js';
import { holdGuide } from './tabs.js';
import { chooseFlows } from './targeting.js';
import { watchTriggers } from './triggers.js';

export interface InitOptions {
  /** The public key of the project. */
  projectKey: string;
  /** Address of the pointer file, which names the release to load. */
  pointerUrl: string;
  /** Where events and `identify` go. Without it nothing is sent. The API is never asked what to show. */
  apiUrl?: string;
  /**
   * Folder of the separately loaded files. Default: the folder this script came from. A bundled SDK
   * (`fnara.mjs`) has none, and without this option it cannot show any guide.
   */
  filesUrl?: string;
  /** Address of the studio file, for a studio link or session and for `loadStudio`. Default: `fnara-studio.js` in `filesUrl`. */
  studioUrl?: string;
}

/** The parts later tickets fill in. Tests replace them. */
const defaults = { chooseFlows, loadPlayer, findElement, waitForElement };

interface Slot {
  playing?: Playing | undefined;
  /** Only while a flow chosen by its rules waits for its delay or its player: do the rules still pass? */
  stillFits?: (() => boolean) | undefined;
  /** The person saw it, so the progress has it. */
  shown?: boolean;
  /** Lets other tabs show the guide again. */
  release?: (() => void) | undefined;
}

/** These belong to the page and not to the person's attention: every tab has them. */
const isPartOfPage = (flow: Flow) =>
  ['hotspot', 'checklist', 'resource_center'].includes(flow.type) || (flow.type === 'announcement' && flow.content.format === 'banner');

export type Core = ReturnType<typeof createCore>;

export function createCore(options: InitOptions, parts: typeof defaults = defaults) {
  const person = createPersonStore(options.projectKey);
  const progress = createProgressStore(options.projectKey);
  const placeInTour = createPlaceInTour(options.projectKey);
  const opened = createOpened(options.projectKey);
  const api = options.apiUrl ? createApi(options.apiUrl, options.projectKey) : undefined;
  // Without somewhere to send them, events are not stored either.
  const events = createEventQueue(api && createOutbox(options.projectKey), () => sender?.plan());
  const identity = api && createIdentity({ projectKey: options.projectKey, api, person, progress, events, changed: identified });
  const sender: ReturnType<typeof createSender> | undefined =
    api && createSender({ api, events, holds: (who) => !!identity?.holds(who), sent: progress.sent });
  /** Flows on the page. No `playing` yet: it waits for its delay, or its player is still loading. */
  const active = new Map<string, Slot>();
  /** Grows when the person leaves, so a call that waited for the release can tell it was made for someone else. */
  let session = 0;
  let pageAt = Date.now();
  /** Flows that already started on this page because their element appeared. */
  const appeared = new Set<string>();
  let lookForElements = () => {};
  let checklists: ReturnType<typeof watchChecklists> | undefined;

  const ready = load();

  /** An `identify` is over: the server may have told about guides and items finished elsewhere. */
  function identified(): void {
    sender?.plan();
    checklists?.refresh();
  }

  function report(flowId: string, event: FlowEventInput): void {
    events.add({ ...event, flowId }, person.current());
    progress.record(flowId, event.type, Date.now());
    // A checklist that shows for the first time tells what was done before, and one may wait for this guide.
    if (event.type === 'guide_shown' || event.type === 'guide_completed') checklists?.refresh();
  }

  async function load(): Promise<Release | undefined> {
    const release = await loadRelease(options.projectKey, options.pointerUrl);
    if (release) events.setRelease(release.number);
    // Early, so that a tour shows without a wait, also one that goes on after a page load.
    if (release?.flows.some(({ type }) => type === 'tour')) preloadPlayer('tour', options.filesUrl);
    if (document.readyState === 'loading') {
      await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    }
    if (release) guard(watch)(release);
    return release;
  }

  function watch(release: Release): void {
    checklists = watchChecklists(release, {
      progress,
      find: parts.findElement,
      report,
      // Also for the resource center, which says how far a checklist is.
      changed: () => [...active.values()].forEach(({ playing }) => guard(() => playing?.onItems?.())()),
    });
    checklists.refresh();
    lookForElements = watchTriggers({
      flows: release.flows,
      find: parts.findElement,
      isReady: (flow, type) => !active.has(flow.id) && !(type === 'element' && appeared.has(flow.id)) && mayShow(release, flow, { type }),
      start: guard(async (flows: Flow[], type: 'click' | 'element') => {
        // Not once: after `reset` and another `identify` there is a new gate.
        while (identity?.gate) await identity.gate;
        progress.visit(Date.now());
        choose(release, { type }, flows);
      }),
    });
  }

  /** `except`: the flow this is about, when it already has its place on the page. */
  function situation(cause: Cause, except?: string): Situation {
    const now = Date.now();
    const { flows, visitAt } = progress.read();
    const history = { ...flows };
    // Chosen but not seen yet: the limits count these too, or two guides could slip in together.
    // One that was left open goes on. It is no new guide, so it keeps its time.
    for (const [id, { shown }] of active) {
      if (!shown && id !== except && history[id]?.state !== 'started') history[id] = { state: 'started', ...history[id], shownAt: now };
    }
    return { cause, url: location.href, traits: person.traits(), now, pageAt, visitAt, history };
  }

  const mayShow = (release: Release, flow: Flow, cause: Cause) =>
    parts.chooseFlows(release, situation(cause, flow.id), [flow]).length > 0;

  function choose(release: Release, cause: Cause, flows = release.flows): void {
    // Chosen for a page the person left, or for other traits. It must not count for the limits, nor keep its old delay.
    for (const [id, { stillFits }] of [...active]) if (stillFits?.() === false) active.delete(id);
    const inactive = flows.filter((flow) => !active.has(flow.id));
    for (const flow of parts.chooseFlows(release, situation(cause), inactive)) {
      if (cause.type === 'element') appeared.add(flow.id);
      play(release, flow, cause);
    }
  }

  /** No `cause`: someone asked for this flow, so it shows at once, whatever its rules. `resume`: it was open on the page before. */
  const play = guard(async (release: Release, flow: Flow, cause?: Cause | { type: 'resume' }) => {
    const { id } = flow;
    const before = active.get(id);
    if (before && !cause) guard(() => before.playing?.onAsked?.())();
    if (before && (cause || !before.stillFits)) return;
    const mine = session;
    const resumes = cause?.type === 'resume';
    const slot: Slot = { stillFits: cause && cause.type !== 'resume' ? () => mayShow(release, flow, cause) : undefined, shown: resumes };
    active.set(id, slot);
    const forget = () => {
      slot.release?.();
      if (active.get(id) === slot) active.delete(id);
    };
    /** A guide that was removed when the person left says nothing any more: it would count for whoever is here now. */
    const ifMine = <A extends unknown[]>(run: (...args: A) => void | Promise<void>) =>
      guard((...args: A) => (mine === session ? run(...args) : undefined));
    /** Sends what they think, straight to the API. */
    const tell = (path: string) =>
      api && (async (answer: object) => mine === session && (await api.post(path, { person: person.current(), ...answer })).result === 'ok');
    const place = cause && placeInTour.read();
    /** It ended since the place was saved, as when another tab with a copy of the place finished it. */
    const isOver = () => !!resumes && !!place && (progress.read().flows[id]?.endedAt ?? 0) >= place.at;
    const context: PlayerContext = {
      release,
      root: () => ensureShadowRoot(OVERLAY_ROOT_ID),
      find: parts.findElement,
      waitFor: parts.waitForElement,
      emit: ifMine((event) => {
        if (event.type === 'guide_shown') slot.shown = true;
        report(id, event);
      }),
      startFlow: ifMine(start),
      asked: !cause,
      steps: place?.flowId === id ? place.steps : [],
      saveSteps: ifMine((steps, isOpen) => {
        if (steps.length) placeInTour.save(id, steps, isOpen);
        // Another guide may have its place there by now.
        else if (placeInTour.read()?.flowId === id) placeInTour.clear();
      }),
      // Read each time: another tab may have opened one.
      get opened() {
        return opened.of(id);
      },
      saveOpened: ifMine((ids) => opened.save(id, ids)),
      doneItems: (flowId = id) => Object.keys(progress.items(flowId)),
      itemClicked: ifMine((itemId) => checklists?.clicked(id, itemId)),
      loadPanel: () => loadPanel(options.filesUrl),
      articleViewed: ifMine((articleId) => events.add({ type: 'article_viewed', articleId }, person.current())),
      rateArticle: tell('article-feedback'),
      reactToUpdate: tell('update-reaction'),
      ended: forget,
    };
    try {
      const { delaySeconds } = flow.targeting;
      if (slot.stillFits && delaySeconds) {
        await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000));
        // The person may have left the page, or seen another guide.
        if (active.get(id) !== slot || !slot.stillFits?.()) return;
      }
      const player = await parts.loadPlayer(flow.type, options.filesUrl);
      if (active.get(id) !== slot) return;
      // Plain HTTP pages have no locks: there, two tabs can show the same guide.
      if (player && navigator.locks && !isPartOfPage(flow)) {
        const release = await holdGuide(`fnara:${options.projectKey}:guide:${id}`, resumes);
        if (!release || active.get(id) !== slot) return release?.();
        slot.release = release;
      }
      // Asked after the lock: the other tab may have finished while this one waited for it.
      if (isOver()) return placeInTour.clear();
      slot.stillFits = undefined;
      slot.playing = player?.(flow, context);
    } finally {
      if (!slot.playing) forget();
    }
  });

  /** Takes every guide off the page. They record nothing. */
  function stopAll(): void {
    const stopping = [...active.values()];
    active.clear();
    for (const { playing, release } of stopping) {
      guard(() => playing?.stop())();
      release?.();
    }
  }

  /** The person left: nothing chosen for them, or asked by them, may show any more. */
  function endSession(): void {
    session++;
    placeInTour.clear();
    appeared.clear();
    stopAll();
  }

  async function decide(cause: Cause): Promise<void> {
    const asked = session;
    const release = await ready;
    // An event belongs to the person who did it. A page load counts for whoever is there now:
    // a page that calls `reset` right after `init` still gets its guides.
    if (!release || (cause.type === 'event' && asked !== session)) return;
    if (cause.type === 'event') checklists?.event(cause.name);
    progress.visit(Date.now());
    // First, so that it keeps its place on the page.
    if (cause.type === 'page_load') resume(release);
    // Someone this browser has no progress for: a moment for the server to say what they already saw.
    if (identity?.gate) {
      while (identity.gate) await identity.gate;
      if (cause.type === 'event' && asked !== session) return;
    }
    choose(release, cause);
    if (cause.type !== 'event') lookForElements();
  }

  /** A tour goes on where it was before the page load, whatever its rules say about this page. */
  function resume(release: Release): void {
    const place = placeInTour.read();
    const flow = place?.isOpen && release.flows.find(({ id }) => id === place.flowId);
    if (flow) play(release, flow, { type: 'resume' });
  }

  function page(): Promise<void> {
    pageAt = Date.now();
    appeared.clear();
    for (const { playing } of [...active.values()]) guard(() => playing?.onRoute?.())();
    return decide({ type: 'page_load' });
  }

  async function start(flowId: string): Promise<void> {
    const asked = session;
    const release = await ready;
    if (asked !== session) return;
    const flow = release?.flows.find((f) => f.id === flowId);
    if (release && flow) play(release, flow);
  }

  // Guarded apart: a host that froze `history` still gets its guides on page load.
  guard(watchRoute)(guard(page));
  guard(page)();
  // The browser can keep a page it leaves, and bring it back as it was. By then a guide in here is out of date:
  // the person may have finished it on another page. So it goes, and coming back counts as a page load.
  for (const type of ['pagehide', 'pageshow'] as const) {
    addEventListener(type, guard(({ persisted }: PageTransitionEvent) => {
      if (!persisted) return;
      stopAll();
      if (type !== 'pageshow') return;
      // A later page of this tab started the studio: only a new load leaves the guides out.
      if (hasStudioSession(options.projectKey)) return location.reload();
      return page();
    }));
  }

  return {
    events,
    person,
    page,
    start,
    identify(id: string, traits?: Record<string, unknown>, identifyOptions?: IdentifyOptions): void | Promise<void> {
      const changed = person.identify(id, traits, identifyOptions);
      const now = person.current();
      // Also when the browser remembers someone else: a tour that went on after a page load was theirs.
      const isOther = now.type === 'known' && progress.identify(now.id);
      if (isOther) opened.clear();
      // The guides on the page were chosen for someone else.
      if (changed || isOther) endSession();
      events.identify(now);
      identity?.identify();
      sender?.plan();
      return decide({ type: 'identify' });
    },
    track(name: string): void | Promise<void> {
      if (typeof name !== 'string' || !name.trim() || name.length > 100) return;
      events.add({ type: 'custom', name }, person.current());
      return decide({ type: 'event', name });
    },
    reset(): void {
      endSession();
      identity?.cancel();
      person.reset();
      progress.reset();
      opened.clear();
    },
    loadStudio(): void | Promise<void> {
      if (options.studioUrl) return loadScript(options.studioUrl);
    },
  };
}
