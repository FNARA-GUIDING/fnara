import type { FlowProgress, SdkEvent, Traits } from '@fnara/contracts';
import type { FlowHistory } from '@fnara/targeting';
import type { QueuedEvent } from './events.js';
import { fingerprint } from './fingerprint.js';
import { isFurther, mergeFlows, type Entry } from './progress-merge.js';
import { storage } from './storage.js';

/** After this long without a page change or an action, the next one begins a new visit. */
const VISIT_GAP_MS = 30 * 60_000;

interface Progress {
  /** `fingerprint` of the known person it belongs to. Left out until `identify`. */
  owner?: string;
  visitAt: number;
  seenAt: number;
  flows: Record<string, Entry>;
  /** When the server last gave the progress of the owner. */
  syncedAt?: number;
  /** `printOf` the traits it has. */
  traits?: string;
}

const STATES: { [T in SdkEvent['type']]?: FlowHistory['state'] } = {
  guide_shown: 'started',
  guide_dismissed: 'dismissed',
  guide_completed: 'completed',
};
/** The events the server makes its progress from. */
const KEPT_BY_SERVER: { [T in SdkEvent['type']]?: true } = {
  guide_shown: true,
  step_viewed: true,
  guide_completed: true,
  guide_dismissed: true,
  checklist_item_completed: true,
};

/** One fingerprint over all traits, in any order. None without traits: they change nothing on the server. */
const printOf = (traits: Traits) => {
  const entries = Object.entries(traits).sort(([a], [b]) => (a < b ? -1 : 1));
  return entries.length ? fingerprint(JSON.stringify(entries)) : undefined;
};

export type ProgressStore = ReturnType<typeof createProgressStore>;

/** What the person already saw, in this browser and, once identified, on the server. Shared by the tabs. */
export function createProgressStore(projectKey: string) {
  const key = `fnara:${projectKey}:progress`;
  const empty = (): Progress => ({ visitAt: 0, seenAt: 0, flows: {} });
  /** For when storage is blocked or full. */
  let memory = empty();
  /** The last write failed: what is in storage is older than `memory`. */
  let unsaved = false;

  /** From storage each time: another tab may have written. */
  function read(): Progress {
    if (unsaved) return memory;
    try {
      const stored = JSON.parse(storage.get(key) ?? 'null') as Progress | null;
      if (stored?.flows) memory = stored;
    } catch {
      // Not ours. The next write replaces it.
    }
    return memory;
  }

  function write(progress: Progress): void {
    memory = progress;
    unsaved = !storage.set(key, JSON.stringify(progress));
  }

  /** The progress, with `now` as the last time the person was active. */
  function activeAt(now: number): Progress {
    const progress = read();
    const isNew = Math.abs(now - progress.seenAt) > VISIT_GAP_MS;
    return { ...progress, seenAt: now, visitAt: isNew ? now : progress.visitAt };
  }

  return {
    read,
    /** The person did something, or came to a page. */
    visit(now: number): void {
      write(activeAt(now));
    },
    record(flowId: string, type: SdkEvent['type'], now: number): void {
      const state = STATES[type];
      if (!state) return;
      // Closing a guide is an action too. After a long pause it begins the visit, so the guide ends in this visit, not the last one.
      const progress = activeAt(now);
      const before = progress.flows[flowId];
      // A guide left open that shows again goes on: it keeps its time.
      if (before?.state === 'started' && state === 'started') return;
      // Never backwards: finished stays finished.
      const next = before && isFurther(before.state, state) ? before.state : state;
      progress.flows[flowId] = {
        shownAt: now,
        ...before,
        state: next,
        ...(next !== 'started' && next !== before?.state && { unconfirmed: true }),
        ...(state === 'started' ? { shownAt: now } : { endedAt: now }),
      };
      write(progress);
    },
    /** Keeps what the person did before they signed in, unless it was someone else. Returns true when it was. */
    identify(personId: string): boolean {
      const owner = fingerprint(personId);
      const progress = read();
      if (progress.owner === owner) return false;
      const isOther = progress.owner !== undefined;
      write({ ...(isOther ? empty() : progress), owner });
      return isOther;
    },
    /** The server has given the progress of this person before. */
    isSynced: () => read().syncedAt !== undefined,
    /** Has the server not heard of the person in this visit, or not of these traits? */
    isStale(traits: Traits, now: number): boolean {
      const { syncedAt, traits: sent } = read();
      const print = printOf(traits);
      return syncedAt === undefined || syncedAt < activeAt(now).visitAt || (print !== undefined && print !== sent);
    },
    /** Takes in what the server answered about this person. `unsent`: flows with events that have not left yet. */
    merge(personId: string, server: FlowProgress[], unsent: Set<string>, traits: Traits, askedAt: number): void {
      const now = Date.now();
      const progress = activeAt(now);
      if (progress.owner !== fingerprint(personId)) return;
      write({
        ...progress,
        flows: mergeFlows(progress.flows, server, unsent, askedAt),
        syncedAt: now,
        ...(Object.keys(traits).length && { traits: printOf(traits)! }),
      });
    },
    /** Events left the browser. `accepted`: the server said that it took them all. */
    sent(entries: QueuedEvent[], accepted: boolean): void {
      const progress = read();
      let changed = false;
      for (const { person, event } of entries) {
        const entry = 'flowId' in event && KEPT_BY_SERVER[event.type] ? progress.flows[event.flowId] : undefined;
        if (!entry) continue;
        entry.sentAt = Date.now();
        if (accepted && person.type === 'known' && fingerprint(person.id) === progress.owner) {
          entry.synced = true;
          if (STATES[event.type] === entry.state) delete entry.unconfirmed;
        }
        changed = true;
      }
      if (changed) write(progress);
    },
    reset(): void {
      memory = empty();
      unsaved = false;
      storage.remove(key);
    },
  };
}
