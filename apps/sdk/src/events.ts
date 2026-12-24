import type { EventPerson, SdkEvent } from '@fnara/contracts';
import { fingerprint } from './fingerprint.js';
import type { Outbox, QueuedEvent, WaitingEvent } from './outbox.js';
import { uuid } from './uuid.js';

export type { QueuedEvent } from './outbox.js';

/** Oldest events go first when nothing takes them away. */
const MAX_EVENTS = 500;
/** The API refuses older ones. */
const MAX_AGE_MS = 7 * 24 * 3_600_000;

type Distribute<E, K extends PropertyKey> = E extends unknown ? Omit<E, K> : never;

/** An event as its author writes it. The queue adds the rest. */
export type EventInput = Distribute<SdkEvent, 'id' | 'at' | 'release'>;
/** Same, for a player: the flow is known. */
export type FlowEventInput = Distribute<Extract<SdkEvent, { flowId: string }>, 'id' | 'at' | 'release' | 'flowId'>;

export interface EventQueue {
  /** What can be sent. Oldest first. */
  readonly entries: QueuedEvent[];
  add(input: EventInput, person: EventPerson): void;
  setRelease(number: number): void;
  /** Was it made before this page? Not told by time, as a clock can be set back. */
  isFromBefore(id: string): boolean;
  /** Makes the stored events of this person ready, and gives all of theirs the hash they have now. */
  identify(person: EventPerson): void;
  /** The server has them, or never will. */
  remove(entries: QueuedEvent[]): void;
  /** Forgets what is too old for the server. */
  expire(): void;
  /** Flows with events, of this person or from before they signed in, that have not left yet. Also of other tabs. */
  unsentFlows(personId: string): Set<string>;
}

/** Holds what happened until it is sent. With an `outbox` it is kept over a reload. */
export function createEventQueue(outbox?: Outbox, changed: () => void = () => {}): EventQueue {
  const entries: QueuedEvent[] = [];
  let waiting: WaitingEvent[] = [];
  let release = 0;
  const madeHere = new Set<string>();
  for (const entry of outbox?.load() ?? []) {
    if ('owner' in entry) waiting.push(entry);
    else entries.push(entry);
  }

  function drop(list: (QueuedEvent | WaitingEvent)[]): void {
    // Taken out first: `outbox?.remove(list.shift())` would not shift without an outbox.
    const { event } = list.shift()!;
    outbox?.remove(event.id);
  }

  function expire(): void {
    const oldest = Date.now() - MAX_AGE_MS;
    for (const list of [entries, waiting]) {
      while (list[0] && list[0].event.at < oldest) drop(list);
    }
  }

  function trim(): void {
    while (entries.length + waiting.length > MAX_EVENTS) {
      const isWaiting = !!waiting[0] && !(entries[0] && entries[0].event.at < waiting[0].event.at);
      drop(isWaiting ? waiting : entries);
    }
  }

  expire();
  trim();

  return {
    entries,
    add(input, person) {
      const entry = { person, event: { ...input, id: uuid(), at: Date.now(), release } };
      madeHere.add(entry.event.id);
      entries.push(entry);
      outbox?.save(entry);
      trim();
      changed();
    },
    setRelease(number) {
      release = number;
      for (const entry of [...entries, ...waiting]) {
        if (entry.event.release) continue;
        entry.event.release = number;
        outbox?.save(entry);
      }
      changed();
    },
    isFromBefore: (id) => !madeHere.has(id),
    identify(person) {
      if (person.type !== 'known') return;
      const owner = fingerprint(person.id);
      for (const entry of entries) if (entry.person.type === 'known' && entry.person.id === person.id) entry.person = person;
      entries.push(...waiting.filter((entry) => entry.owner === owner).map(({ event }) => ({ person, event })));
      waiting = waiting.filter((entry) => entry.owner !== owner);
      entries.sort((a, b) => a.event.at - b.event.at);
    },
    remove(sent) {
      for (const entry of sent) {
        const at = entries.indexOf(entry);
        if (at >= 0) entries.splice(at, 1);
        outbox?.remove(entry.event.id);
      }
    },
    expire,
    unsentFlows(personId) {
      const owner = fingerprint(personId);
      // What another known person did is not theirs.
      const theirs = [...entries, ...waiting, ...(outbox?.load() ?? [])].filter((entry) =>
        'owner' in entry ? entry.owner === owner : entry.person.type === 'anonymous' || entry.person.id === personId,
      );
      return new Set(theirs.flatMap(({ event }) => ('flowId' in event ? [event.flowId] : [])));
    },
  };
}
