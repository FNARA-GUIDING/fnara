/** What the dashboard and the API share about publishing and release files. */
import type { FrequencyLimits, Language, Theme } from './release.js';

/** All of them go live together, or none. A paused guide goes live too. */
export interface Publish {
  itemIds: string[];
}

export interface PublishProblem {
  /** Where to fix it, from the top of the draft: `content.steps.0.blocks`. */
  path: string;
  /** Can be shown to people as it is. */
  message: string;
}

export interface ItemProblems {
  itemId: string;
  name: string;
  problems: PublishProblem[];
}

export interface PublishResult {
  /** Empty when everything can be published. An item can be here that was not asked for: a live one that the change would break. */
  items: ItemProblems[];
  /** The release that brings it to people. Null when there are problems, or when it was only a check: nothing was published. */
  release: ReleaseInfo | null;
}

/** Answer of `GET /v1/projects/:projectId/changes`. */
export interface WaitingChanges {
  /** Live guides, articles and updates whose draft was saved after they were published, and not discarded since. */
  count: number;
}

/** `queued` and `building` are on their way. After `failed`, people keep the release they had. */
export type ReleaseState = 'queued' | 'building' | 'ready' | 'failed';

export interface ReleaseInfo {
  number: number;
  state: ReleaseState;
  /** The one that people get now. */
  isLive: boolean;
  requestedAt: string;
  requestedBy: string | null;
  finishedAt: string | null;
  /** Why the last attempt failed. A `queued` release that has one is tried again. */
  error: string | null;
}

export interface Releases {
  /** The address for the snippet. There is a file only after the first release. */
  pointerUrl: string;
  /** Newest first, without the ones that a newer request replaced. */
  releases: ReleaseInfo[];
}

/** Settings that are part of the release file. */
export interface ReleaseSettings {
  theme: Theme;
  frequency: FrequencyLimits;
  languages: { main: Language; others: Language[] };
}

/** What is left out stays as it is. Removing a language removes its translations. */
export type ChangeReleaseSettings = Partial<ReleaseSettings>;
