import type { EventPerson } from '@fnara/contracts';
import type { Answer, Api } from './api.js';
import { createBackoff } from './backoff.js';
import type { EventQueue, QueuedEvent } from './events.js';
import { guard } from './guard.js';

const EVERY_MS = 5000;
const MAX_BATCH = 50;
/** A browser takes about 64 KB of requests from a page that goes. */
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
 * Sends the queue in batches: every few seconds, at once when a batch is full, and when the page is hidden or left.
 * A stored event goes only when the API has answered for it. A page that is gone hears no answer, so the next one
 * sends the event again: the same id counts once, and a lost event does not come back.
 * Call `plan` when there may be something new to send.
 */
export function createSender({ api, events, holds, sent }: SenderParts) {
  const retry = createBackoff();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  /** Sent as the page went: not sent that way again while it stays hidden. */
  const left = new Set<string>();
  const ready = () => events.entries.filter(({ person, event }) => event.release && !holds(person) && !api.refuses(person));

  function plan(): void {
    clearTimeout(timer);
    if (busy) return;
    const waiting = ready();
    if (!waiting.length) return;
    const { at } = waiting[0]!.event;
    // What waited since a page before this one does not wait again.
    const isDue = waiting.length >= MAX_BATCH || events.isFromBefore(waiting[0]!.event.id);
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
    take(batch.entries, answer);
    plan();
  }

  function take(entries: QueuedEvent[], answer: Answer): void {
    // Refused too: the events of the next person must not go in a row without a pause.
    if (answer.result === 'later' || answer.result === 'refused') return retry.failed();
    retry.succeeded();
    // An invalid batch goes too: it must not block the ones after it.
    events.remove(entries);
    if (answer.result === 'ok') sent(entries, !(answer.body as { refused?: number } | null)?.refused);
  }

  /** The answer for what was sent as the page went, when the page is still there. */
  async function takeLate(entries: QueuedEvent[], request: Promise<Answer>): Promise<void> {
    take(entries, await request);
    plan();
  }

  /** The page is hidden or about to go. Also what still waits for `identify` goes: this may be the last chance. */
  function leave(): void {
    events.expire();
    for (;;) {
      const batch = batchOf(events.entries.filter(({ person, event }) => event.release && !left.has(event.id) && !api.refuses(person)));
      const request = batch && api.leave('events', bodyOf(batch));
      if (!batch || !request) return;
      for (const { event } of batch.entries) left.add(event.id);
      sent(batch.entries, false);
      if (request !== 'unanswered') guard(takeLate)(batch.entries, request);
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
