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
  const retry = createBackoff();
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
      const limit = setTimeout(() => openGate(), GATE_MS);
      openGate = () => {
        clearTimeout(limit);
        gate = undefined;
        resolve();
      };
    });
  }

  function plan(): void {
    clearTimeout(timer);
    if (pending && !busy && !api.refused) timer = setTimeout(guard(send), retry.wait());
  }

  async function send(): Promise<void> {
    const request = pending;
    if (!request || busy || api.refused) return;
    busy = true;
    const askedAt = Date.now();
    const answer = await api.post('identify', request);
    busy = false;
    const given = answer.result === 'ok' ? (answer.body as { progress?: FlowProgress[] } | null)?.progress : undefined;
    if (answer.result === 'later' || (answer.result === 'ok' && !Array.isArray(given))) retry.failed();
    else {
      retry.succeeded();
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
      if (!progress.isSynced() && !retry.failures && !api.refused) shutGate();
    },
    holds: (who: { type: string; id: string }) => who.type === 'known' && pending?.person.id === who.id && retry.failures < HOLD_FAILURES,
    /** The person signed out. */
    cancel(): void {
      pending = undefined;
      clearTimeout(timer);
      openGate();
    },
  };
}
