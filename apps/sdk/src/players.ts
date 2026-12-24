import type { Flow, FlowType, Release } from '@fnara/contracts';
import type { FlowEventInput } from './events.js';
import { loadScript, origin } from './files.js';
import type { FindElement, waitForElement } from './finder.js';

/** What a player gets from the core. */
export interface PlayerContext {
  release: Release;
  /** Shadow root for everything the player draws. Made on first use. */
  root(): ShadowRoot;
  /** Is the element on the page now? */
  find: FindElement;
  /**
   * Waits for a late element, and says how far the match can be trusted. Never rejects.
   * Abort the signal when the wait is no longer needed, at the latest in `stop` and before `ended`.
   * An aborted wait gives `missing` too, so check the signal before acting on the result.
   */
  waitFor: typeof waitForElement;
  emit(event: FlowEventInput): void;
  startFlow(flowId: string): void;
  /** Someone asked for this flow, so it may take the place of another. */
  asked: boolean;
  /** Tours, and surveys with their questions. Ids of the steps the person already saw in this tab, the current one last. Empty: start at the first. */
  steps: string[];
  /** Keeps `steps` over a page load. `isOpen`: the tour goes on by itself on the next page. An empty list forgets them. */
  saveSteps(steps: string[], isOpen: boolean): void;
  /** Hotspots only. Ids of those the person already opened, also on another page. */
  opened: string[];
  /** Keeps `opened` over a page load. An empty list forgets them. */
  saveOpened(ids: string[]): void;
  /** Checklists only. Ids of the finished items, also of some that the list no longer has. */
  doneItems(): string[];
  /** The person clicked an item. Ticks it when that is what it waits for. */
  itemClicked(itemId: string): void;
  /** The flow ended by itself. The core forgets it and does not call `stop`. */
  ended(): void;
}

/** A flow on the page. */
export interface Playing {
  /** Remove every trace from the page. */
  stop(): void;
  /** The address changed. */
  onRoute?(): void;
  /** Checklists only. `doneItems` changed. */
  onItems?(): void;
  /** Someone asked for this flow while it was on the page already. */
  onAsked?(): void;
}

/** Shows one flow. Returns nothing when there is nothing to show. Wrap own event listeners in `guard`. */
export type Player<F extends Flow = Flow> = (flow: F, context: PlayerContext) => Playing | undefined;

type PlayerOf<T extends FlowType> = Player<Extract<Flow, { type: T }>>;
type LoadPlayer = (type: FlowType, filesUrl?: string) => Promise<Player | undefined>;

declare global {
  /** Each separate file adds its exports here, under its flow type. See `build.mjs`. */
  var FnaraParts: { [T in FlowType]?: { play: PlayerOf<T> } } | undefined;
}

/** Players are each in a file of their own, so the core stays small. */
const separate: { [T in FlowType]?: string } = {
  tour: 'fnara-tour.js',
  announcement: 'fnara-announcement.js',
  checklist: 'fnara-checklist.js',
  hotspot: 'fnara-hotspot.js',
  survey: 'fnara-survey.js',
  resource_center: 'fnara-resource-center.js',
};

const loading = new Map<FlowType, Promise<void>>();

/** Undefined when this SDK cannot show the type. A failed file is tried again next time. */
export const loadPlayer: LoadPlayer = async (type, filesUrl = origin.filesUrl) => {
  const file = separate[type];
  // A bundled SDK without `filesUrl` does not know where the files are.
  if (file && !filesUrl) return undefined;
  if (file && !globalThis.FnaraParts?.[type]) {
    if (!loading.has(type)) {
      loading.set(type, loadScript(filesUrl.replace(/\/?$/, '/') + file).finally(() => loading.delete(type)));
    }
    await loading.get(type);
  }
  return globalThis.FnaraParts?.[type]?.play as Player | undefined;
};

/** Fetches a file before it is needed, so its guides show without a wait. A failed one is loaded again when needed. */
export function preloadPlayer(type: FlowType, filesUrl?: string): void {
  loadPlayer(type, filesUrl).catch(() => {});
}
