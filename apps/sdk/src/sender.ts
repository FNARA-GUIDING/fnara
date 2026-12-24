import type { EventPerson } from '@fnara/contracts';
import type { Api } from './api.js';
import { createBackoff } from './backoff.js';
import type { EventQueue, QueuedEvent } from './events.js';
import { guard } from './guard.js';

const EVERY_MS = 5000;
const MAX_BATCH = 50;
/** A browser takes about 64 KB of beacons. */
const MAX_BYTES = 60_000;

interface SenderParts {
  api: Api;
  events: EventQueue;
  /** Should the events of this person still wait? */
  holds(person: EventPerson): boolean;
  /** `accepted`: the server said that it took them all. */
  sent(entries: QueuedEvent[], accepted: boolean): void;
}

/** The events of one person, the one who waited longest: a batch holds one. */
function batchOf(entries: QueuedEvent[]) {
  const person = entries[0]?.person;
  if (!person) return undefined;
  let bytes = 0;
  const same = entries.filter(
    (entry, i) =>
      entry.person.type === person.type &&
      entry.person.id === person.id &&
      // The first always goes, so that an oversized one cannot stay forever.
      ((bytes += new TextEncoder().encode(JSON.stringify(entry.event)).length) < MAX_BYTES || !i),
  );
  return { person, entries: same.slice(0, MAX_BATCH) };
}

const bodyOf = ({ person, entries }: NonNullable<ReturnType<typeof batchOf>>) => ({ person, events: entries.map(({ event }) => event) });

/**
 * Sends the queue in batches: every few seconds, at once when a batch is full, and with a beacon when the page is
 * hidden or left. Call `plan` when there may be something new to send.
 */
export function createSender({ api, events, holds, sent }: SenderParts) {
  const retry = createBackoff();
  /** These waited since a page before this one: they do not wait again. Not told by time, as a clock can be set back. */
  const old = new Set(events.entries.map(({ event }) => event.id));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  /** Beaconed, but kept: not sent by beacon again while the page stays hidden. */
  const left = new Set<string>();
  const ready = () => events.entries.filter(({ person, event }) => event.release && !holds(person) && !api.refuses(person));

  function plan(): void {
    clearTimeout(timer);
    if (busy) return;
    const waiting = ready();
    if (!waiting.length) return;
    const { at } = waiting[0]!.event;
    const isDue = waiting.length >= MAX_BATCH || old.has(waiting[0]!.event.id);
    const due = isDue ? 0 : Math.min(EVERY_MS, Math.max(0, at + EVERY_MS - Date.now()));
    timer = setTimeout(guard(send), Math.max(due, retry.wait()));
  }

  async function send(): Promise<void> {
    events.expire();
    const batch = batchOf(ready());
    if (!batch || busy) return;
    busy = true;
    const answer = await api.post('events', bodyOf(batch));
    busy = false;
    if (answer.result === 'later') retry.failed();
    else if (answer.result !== 'refused') {
      retry.succeeded();
      // An invalid batch goes too: it must not block the ones after it.
      events.remove(batch.entries);
      if (answer.result === 'ok') sent(batch.entries, !(answer.body as { refused?: number } | null)?.refused);
    }
    plan();
  }

  /** The page is hidden or about to go. Also what still waits for `identify` goes: this may be the last chance. */
  function leave(): void {
    events.expire();
    for (;;) {
      const batch = batchOf(events.entries.filter(({ person, event }) => event.release && !left.has(event.id) && !api.refuses(person)));
      if (!batch || !api.beacon('events', bodyOf(batch))) return;
      sent(batch.entries, false);
      // Without a sign that the API is there, a copy stays. The same id counts once.
      if (api.reachable) events.remove(batch.entries);
      else for (const { event } of batch.entries) left.add(event.id);
    }
  }

  function comeBack(): void {
    left.clear();
    plan();
  }

  document.addEventListener(
    'visibilitychange',
    guard(() => (document.visibilityState === 'hidden' ? leave() : comeBack())),
  );
  addEventListener('pagehide', guard(leave));
  addEventListener(
    'pageshow',
    guard(({ persisted }: PageTransitionEvent) => {
      if (persisted) comeBack();
    }),
  );
  plan();

  return { plan };
}
