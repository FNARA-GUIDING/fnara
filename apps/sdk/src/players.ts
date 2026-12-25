import type { Flow, FlowType, Release, UpdateReaction } from '@fnara/contracts';
import type { FlowEventInput } from './events.js';
import { loadScript, origin } from './files.js';
import type { FindElement, waitForElement } from './finder.js';
import type { createPanel } from './resource-panel.js';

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
  /** Ids of the hotspots the person already opened, or of the product updates they saw, also on another page. */
  opened: string[];
  /** Keeps `opened` over a page load. An empty list forgets them. */
  saveOpened(ids: string[]): void;
  /** Ids of the finished items of a checklist, also of some that it no longer has. Of this flow, when no other is given. */
  doneItems(flowId?: string): string[];
  /** The person clicked an item. Ticks it when that is what it waits for. */
  itemClicked(itemId: string): void;
  /** Resource center only. Loads what its button opens. Undefined when this SDK does not know where the files are. */
  loadPanel(): Promise<typeof createPanel | undefined>;
  /** Resource center only. An article was opened. */
  articleViewed(articleId: string): void;
  /** Resource center only. Tells whether an article helped. False: it did not arrive. Missing: there is no API to tell. */
  rateArticle?: ((answer: { articleId: string; helpful: boolean }) => Promise<boolean>) | undefined;
  /** Resource center only. A reaction to a product update, or null to take it back. As `rateArticle`. */
  reactToUpdate?: ((answer: { updateId: string; reaction: UpdateReaction | null }) => Promise<boolean>) | undefined;
  /** The flow ended by itself. The core forgets it and does not call `stop`. */
  ended(): void;
}

/** A flow on the page. */
export interface Playing {
  /** Remove every trace from the page. */
  stop(): void;
  /** The address changed. */
  onRoute?(): void;
  /** `doneItems` of a checklist changed. */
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
  var FnaraParts: ({ [T in FlowType]?: { play: PlayerOf<T> } } & { resource_panel?: { createPanel: typeof createPanel } }) | undefined;
}

type Part = FlowType | 'resource_panel';

/** Players are each in a file of their own, so the core stays small. */
const separate: { [T in Part]: string } = {
  tour: 'fnara-tour.js',
  announcement: 'fnara-announcement.js',
  checklist: 'fnara-checklist.js',
  hotspot: 'fnara-hotspot.js',
  survey: 'fnara-survey.js',
  resource_center: 'fnara-resource-center.js',
  resource_panel: 'fnara-resource-panel.js',
};

const loading = new Map<Part, Promise<void>>();

/** Without `filesUrl` a bundled SDK does not know where the files are, and loads nothing. A failed file is tried again next time. */
async function loadPart(type: Part, filesUrl = origin.filesUrl): Promise<void> {
  if (!filesUrl || globalThis.FnaraParts?.[type]) return;
  if (!loading.has(type)) {
    loading.set(type, loadScript(filesUrl.replace(/\/?$/, '/') + separate[type]).finally(() => loading.delete(type)));
  }
  await loading.get(type);
}

/** Undefined when this SDK cannot show the type. */
export const loadPlayer: LoadPlayer = async (type, filesUrl) => {
  // From a newer release than this SDK.
  if (!(type in separate)) return undefined;
  await loadPart(type, filesUrl);
  return globalThis.FnaraParts?.[type]?.play as Player | undefined;
};

export async function loadPanel(filesUrl?: string): Promise<typeof createPanel | undefined> {
  await loadPart('resource_panel', filesUrl);
  return globalThis.FnaraParts?.resource_panel?.createPanel;
}

/** Fetches a file before it is needed, so its guides show without a wait. A failed one is loaded again when needed. */
export function preloadPlayer(type: FlowType, filesUrl?: string): void {
  loadPlayer(type, filesUrl).catch(() => {});
}
