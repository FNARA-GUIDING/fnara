import type { EventPerson, SdkEvent } from '@fnara/contracts';
import { fingerprint } from './fingerprint.js';
import { storage } from './storage.js';

export interface QueuedEvent {
  /** Who did it. Can differ between entries: a batch holds one person. */
  person: EventPerson;
  /** `release` is 0 until the release is loaded. Do not send it before. */
  event: SdkEvent;
}

/** An event of a known person from an earlier page. Who that is, is only known again after `identify`. */
export interface WaitingEvent {
  /** `fingerprint` of the person's id. */
  owner: string;
  event: SdkEvent;
}

export type Outbox = ReturnType<typeof createOutbox>;

/**
 * Keeps unsent events over a reload. One key for each event, so that tabs that write at the same time lose nothing.
 * The id and the hash of a known person are never written: an id is often an email address.
 */
export function createOutbox(projectKey: string) {
  const prefix = `fnara:${projectKey}:event:`;

  function read(key: string): QueuedEvent | WaitingEvent | undefined {
    try {
      const entry = JSON.parse(storage.get(key) ?? 'null') as QueuedEvent | WaitingEvent | null;
      return entry?.event?.id && ('owner' in entry || entry.person?.id) ? entry : undefined;
    } catch {
      return undefined;
    }
  }

  return {
    /** Oldest first. Removes what cannot be read. */
    load(): (QueuedEvent | WaitingEvent)[] {
      const entries = storage.keys(prefix).flatMap((key) => {
        const entry = read(key);
        if (!entry) storage.remove(key);
        return entry ? [entry] : [];
      });
      return entries.sort((a, b) => a.event.at - b.event.at);
    },
    save(entry: QueuedEvent | WaitingEvent): void {
      const { event } = entry;
      const kept = 'person' in entry && entry.person.type === 'known' ? { owner: fingerprint(entry.person.id), event } : entry;
      storage.set(prefix + event.id, JSON.stringify(kept));
    },
    remove(id: string): void {
      storage.remove(prefix + id);
    },
  };
}
