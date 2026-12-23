import type { EventPerson, SdkEvent } from '@fnara/contracts';
import { uuid } from './uuid.js';

/** Oldest events go first when nothing takes them away. */
const MAX_EVENTS = 500;

type Distribute<E, K extends PropertyKey> = E extends unknown ? Omit<E, K> : never;

/** An event as its author writes it. The queue adds the rest. */
export type EventInput = Distribute<SdkEvent, 'id' | 'at' | 'release'>;
/** Same, for a player: the flow is known. */
export type FlowEventInput = Distribute<Extract<SdkEvent, { flowId: string }>, 'id' | 'at' | 'release' | 'flowId'>;

export interface QueuedEvent {
  /** Who did it. Can differ between entries: a batch holds one person. */
  person: EventPerson;
  /** `release` is 0 until the release is loaded. Do not send it before. */
  event: SdkEvent;
}

export interface EventQueue {
  readonly entries: QueuedEvent[];
  add(input: EventInput, person: EventPerson): void;
  setRelease(number: number): void;
}

/** Holds what happened, in memory. Sending and keeping it over a reload come with the events ticket (#22). */
export function createEventQueue(): EventQueue {
  const entries: QueuedEvent[] = [];
  let release = 0;
  return {
    entries,
    add(input, person) {
      entries.push({ person, event: { ...input, id: uuid(), at: Date.now(), release } });
      if (entries.length > MAX_EVENTS) entries.shift();
    },
    setRelease(number) {
      release = number;
      for (const { event } of entries) event.release ||= number;
    },
  };
}
