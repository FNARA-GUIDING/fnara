import type { Flow, Release } from '@fnara/contracts';
import { OVERLAY_ROOT_ID, ensureShadowRoot } from '@fnara/ui-primitives';
import { createEventQueue } from './events.js';
import { loadScript } from './files.js';
import { findElement, waitForElement } from './finder.js';
import { guard } from './guard.js';
import { createPersonStore, type IdentifyOptions } from './person.js';
import { loadPlayer, type Playing, type PlayerContext } from './players.js';
import { loadRelease } from './release.js';
import { watchRoute } from './route.js';
import { chooseFlows, type Situation } from './targeting.js';

export interface InitOptions {
  /** The public key of the project. */
  projectKey: string;
  /** Address of the pointer file, which names the release to load. */
  pointerUrl: string;
  /** Where events go. The API is never asked what to show. */
  apiUrl?: string;
  /** Folder of the separately loaded files. Default: the folder this script came from. */
  filesUrl?: string;
  /** Where to load the studio script from. Loaded lazily, never bundled. */
  studioUrl?: string;
}

/** The parts later tickets fill in. Tests replace them. */
const defaults = { chooseFlows, loadPlayer, findElement, waitForElement };

export type Core = ReturnType<typeof createCore>;

export function createCore(options: InitOptions, parts: typeof defaults = defaults) {
  const person = createPersonStore(options.projectKey);
  const events = createEventQueue();
  /** Flows on the page. No `playing` yet: its player is still loading. */
  const active = new Map<string, { playing?: Playing | undefined }>();
  /** Grows when the person leaves, so a call that waited for the release can tell it was made for someone else. */
  let session = 0;

  const ready = load();

  async function load(): Promise<Release | undefined> {
    const release = await loadRelease(options.projectKey, options.pointerUrl);
    if (release) events.setRelease(release.number);
    if (document.readyState === 'loading') {
      await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    }
    return release;
  }

  const play = guard(async (release: Release, flow: Flow) => {
    const { id } = flow;
    if (active.has(id)) return;
    const slot: { playing?: Playing | undefined } = {};
    active.set(id, slot);
    const forget = () => {
      if (active.get(id) === slot) active.delete(id);
    };
    const context: PlayerContext = {
      release,
      root: () => ensureShadowRoot(OVERLAY_ROOT_ID),
      find: parts.findElement,
      waitFor: parts.waitForElement,
      emit: guard((event) => events.add({ ...event, flowId: id }, person.current())),
      startFlow: guard(start),
      ended: forget,
    };
    try {
      const player = await parts.loadPlayer(flow.type, options.filesUrl);
      if (active.get(id) !== slot) return;
      slot.playing = player?.(flow, context);
    } finally {
      if (!slot.playing) forget();
    }
  });

  /** The person left: nothing chosen for them, or asked by them, may show any more. */
  function endSession(): void {
    session++;
    const stopping = [...active.values()];
    active.clear();
    for (const { playing } of stopping) guard(() => playing?.stop())();
  }

  async function decide(cause: Situation['cause']): Promise<void> {
    const asked = session;
    const release = await ready;
    // An event belongs to the person who did it. A page load counts for whoever is there now:
    // a page that calls `reset` right after `init` still gets its guides.
    if (!release || (cause.type === 'event' && asked !== session)) return;
    const situation = { cause, url: location.href, traits: person.traits() };
    for (const flow of parts.chooseFlows(release, situation)) play(release, flow);
  }

  function page(): Promise<void> {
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

  return {
    events,
    person,
    page,
    start,
    identify(id: string, traits?: Record<string, unknown>, identifyOptions?: IdentifyOptions): void | Promise<void> {
      // The guides on the page were chosen for someone else.
      if (person.identify(id, traits, identifyOptions)) endSession();
      return decide({ type: 'identify' });
    },
    track(name: string): void | Promise<void> {
      if (typeof name !== 'string' || !name.trim() || name.length > 100) return;
      events.add({ type: 'custom', name }, person.current());
      return decide({ type: 'event', name });
    },
    reset(): void {
      endSession();
      person.reset();
    },
    loadStudio(): void | Promise<void> {
      if (options.studioUrl) return loadScript(options.studioUrl);
    },
  };
}
