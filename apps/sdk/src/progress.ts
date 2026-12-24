import type { SdkEvent } from '@fnara/contracts';
import type { FlowHistory } from '@fnara/targeting';
import { storage } from './storage.js';

/** After this long without a page change or an action, the next one begins a new visit. */
const VISIT_GAP_MS = 30 * 60_000;

interface Progress {
  /** `fingerprint` of the known person it belongs to. Left out until `identify`. */
  owner?: string;
  visitAt: number;
  seenAt: number;
  flows: Record<string, FlowHistory>;
}

const STATES: { [T in SdkEvent['type']]?: FlowHistory['state'] } = {
  guide_shown: 'started',
  guide_dismissed: 'dismissed',
  guide_completed: 'completed',
};
const ORDER = ['started', 'dismissed', 'completed'];

/** FNV-1a. Enough to tell two people apart, so that the id, often an email address, is not stored as text. */
function fingerprint(id: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

export type ProgressStore = ReturnType<typeof createProgressStore>;

/** What the person already saw, in this browser. Shared by its tabs. The events ticket (#22) adds what the server knows. */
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
      progress.flows[flowId] = {
        shownAt: now,
        ...before,
        // Never backwards: finished stays finished.
        state: before && ORDER.indexOf(before.state) > ORDER.indexOf(state) ? before.state : state,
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
    reset(): void {
      memory = empty();
      unsaved = false;
      storage.remove(key);
    },
  };
}
