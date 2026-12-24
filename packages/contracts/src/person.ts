import type { EventPerson } from './events.js';

/** `null` means not set. */
export type TraitValue = string | number | boolean | null;

export type Traits = Record<string, TraitValue>;

/** What `identify` sends. The key is in the body, as for events. */
export interface IdentifyRequest {
  projectKey: string;
  person: Extract<EventPerson, { type: 'known' }>;
  /** Who this was until now. What that person did moves to the known one, once and for good. */
  anonymousId?: string;
  /** Added to the traits the person has. `null` removes one. */
  traits?: Traits;
}

export interface IdentifyAnswer {
  /** One entry for each flow the person has met, on any browser. */
  progress: FlowProgress[];
}

/** `completed` stays `completed`. `dismissed` can only become `completed`. */
export type ProgressState = 'started' | 'completed' | 'dismissed';

export interface FlowProgress {
  flowId: string;
  state: ProgressState;
  /** The tour step seen last. */
  stepId: string | null;
  /** Ids of the finished checklist items. */
  completedItems: string[];
  timesShown: number;
  /** Unix epoch milliseconds. */
  lastShownAt: number;
}
