import type { FlowProgress, IdentifyRequest } from '@fnara/contracts';
import type { Api } from './api.js';
import { createBackoff } from './backoff.js';
import type { EventQueue } from './events.js';
import { fingerprint } from './fingerprint.js';
import { guard } from './guard.js';
import type { PersonStore } from './person.js';
import type { ProgressStore } from './progress.js';
import { storage } from './storage.js';

/** The longest that guides wait for the first progress of a person. */
const GATE_MS = 1000;
/** So often their events wait for `identify` to get through. Then they go without it. */
const HOLD_FAILURES = 3;
/** Anonymous people of one browser that still have to be merged. */
const MAX_MERGES = 5;
/** So long after an `identify` that failed or took too long, pages do not wait for the next one. */
const SKIP_WAIT_MS = 5 * 60_000;

interface IdentityParts {
  projectKey: string;
  api: Api;
  person: PersonStore;
  progress: ProgressStore;
  events: EventQueue;
  /** An attempt is over: events may be free to go. */
  changed(): void;
}

type Request = Omit<IdentifyRequest, 'projectKey'>;

/** Tells the server who the person is, and takes in the progress it answers with. */
export function createIdentity({ projectKey, api, person, progress, events, changed }: IdentityParts) {
  /** The anonymous people that still have to be merged, kept over a reload. */
  const mergeKey = `fnara:${projectKey}:merge`;
  /** When `identify` last failed or was too slow, kept over page loads. */
  const slowKey = `fnara:${projectKey}:slow`;
  const retry = createBackoff();
  /** Goes up when another person takes over: what was asked before no longer counts. */
  let generation = 0;
  let askingFor: string | undefined;
  let pending: Request | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let gate: Promise<void> | undefined;
  let openGate = () => {};

  /** Ids still to merge into the person with this fingerprint. */
  function toMerge(owner: string): string[] {
    try {
      const stored = JSON.parse(storage.get(mergeKey) ?? 'null') as { owner?: string; ids?: string[] } | null;
      return stored?.owner === owner && Array.isArray(stored.ids) ? stored.ids : [];
    } catch {
      return [];
    }
  }

  function keep(owner: string, ids: string[]): void {
    if (ids.length) storage.set(mergeKey, JSON.stringify({ owner, ids }));
    else storage.remove(mergeKey);
  }

  function shutGate(): void {
    gate ??= new Promise((resolve) => {
      const limit = setTimeout(() => {
        storage.set(slowKey, `${Date.now()}`);
        openGate();
      }, GATE_MS);
      openGate = () => {
        clearTimeout(limit);
        gate = undefined;
        resolve();
      };
    });
  }

  /** The answer under way is for someone who left. */
  function drop(): void {
    generation++;
    busy = false;
    openGate();
  }

  function plan(): void {
    clearTimeout(timer);
    if (pending && !busy && !api.refuses(pending.person)) timer = setTimeout(guard(send), retry.wait());
  }

  async function send(): Promise<void> {
    const request = pending;
    if (!request || busy || api.refuses(request.person)) return;
    busy = true;
    askingFor = request.person.id;
    const asked = generation;
    const askedAt = Date.now();
    const answer = await api.post('identify', request);
    if (asked !== generation) return;
    busy = false;
    const given = answer.result === 'ok' ? (answer.body as { progress?: FlowProgress[] } | null)?.progress : undefined;
    if (answer.result === 'later' || (answer.result === 'ok' && !Array.isArray(given))) {
      retry.failed();
      storage.set(slowKey, `${Date.now()}`);
    } else {
      storage.remove(slowKey);
      if (answer.result === 'refused') retry.failed();
      else retry.succeeded();
      if (pending === request) pending = undefined;
      if (given) accept(request, given, askedAt);
    }
    openGate();
    plan();
    changed();
  }

  function accept(request: Request, given: FlowProgress[], askedAt: number): void {
    const { person: who, anonymousId, traits = {} } = request;
    progress.merge(who.id, given, events.unsentFlows(who.id), traits, askedAt);
    if (!anonymousId) return;
    person.merged(anonymousId);
    const owner = fingerprint(who.id);
    const rest = toMerge(owner).filter((id) => id !== anonymousId);
    keep(owner, rest);
    // One a request: the next one now.
    if (rest[0] && !pending) pending = { ...request, anonymousId: rest[0] };
  }

  return {
    /** Set while guides should wait for the server. */
    get gate() {
      return gate;
    },
    /** After every `identify` of the host page. Asks the server at most once in a visit, unless something changed. */
    identify(): void {
      const who = person.current();
      if (who.type !== 'known') return;
      if (busy && askingFor !== who.id) drop();
      const owner = fingerprint(who.id);
      const current = person.mergeFrom();
      const ids = [...new Set([...toMerge(owner), ...(current ? [current] : [])])].slice(-MAX_MERGES);
      if (ids.length) keep(owner, ids);
      const anonymousId = ids[0];
      const traits = person.traits();
      if (!anonymousId && !progress.isStale(traits, Date.now())) {
        pending = undefined;
        return;
      }
      if (pending?.person.id !== who.id) retry.succeeded();
      const next: Request = { person: who, traits, ...(anonymousId && { anonymousId }) };
      // The same as what is on the way already is not sent twice.
      if (JSON.stringify(next) !== JSON.stringify(pending)) pending = next;
      plan();
      const age = Date.now() - Number(storage.get(slowKey));
      const isSlow = age >= 0 && age < SKIP_WAIT_MS;
      if (!progress.isSynced() && !retry.failures && !isSlow && !api.refuses(who)) shutGate();
    },
    holds: (who: { type: string; id: string }) => who.type === 'known' && pending?.person.id === who.id && retry.failures < HOLD_FAILURES,
    /** The person signed out. */
    cancel(): void {
      pending = undefined;
      clearTimeout(timer);
      drop();
    },
  };
}
