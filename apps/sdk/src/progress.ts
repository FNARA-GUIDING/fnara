import type { SdkEvent } from '@fnara/contracts';
import type { FlowHistory } from '@fnara/targeting';
import { storage } from './storage.js';

/** After this long without a page change or an action, the next one begins a new visit. */
const VISIT_GAP_MS = 30 * 60_000;

interface Progress {
  /** The known person it belongs to. Left out until `identify`. */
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

export type ProgressStore = ReturnType<typeof createProgressStore>;

/** What the person already saw, in this browser. Shared by its tabs. The events ticket (#22) adds what the server knows. */
export function createProgressStore(projectKey: string) {
  const key = `fnara:${projectKey}:progress`;
  const empty = (): Progress => ({ visitAt: 0, seenAt: 0, flows: {} });
  /** For when storage is blocked. */
  let memory = empty();

  /** From storage each time: another tab may have written. */
  function read(): Progress {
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
    storage.set(key, JSON.stringify(progress));
  }

  return {
    read,
    /** The person did something, or came to a page. */
    visit(now: number): void {
      const progress = read();
      const isNew = Math.abs(now - progress.seenAt) > VISIT_GAP_MS;
      write({ ...progress, seenAt: now, visitAt: isNew ? now : progress.visitAt });
    },
    record(flowId: string, type: SdkEvent['type'], now: number): void {
      const state = STATES[type];
      if (!state) return;
      const progress = read();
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
    /** Keeps what the person did before they signed in, unless it was someone else. */
    identify(owner: string): void {
      const progress = read();
      if (progress.owner === owner) return;
      write({ ...(progress.owner === undefined ? progress : empty()), owner });
    },
    reset(): void {
      memory = empty();
      storage.remove(key);
    },
  };
}
