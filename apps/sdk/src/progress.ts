import type { FlowProgress, SdkEvent, Traits } from '@fnara/contracts';
import type { FlowHistory } from '@fnara/targeting';
import type { QueuedEvent } from './events.js';
import { fingerprint } from './fingerprint.js';
import { isFurther, mergeFlows, type Entry, type Items } from './progress-merge.js';
import { storage } from './storage.js';

/** After this long without a page change or an action, the next one begins a new visit. */
const VISIT_GAP_MS = 30 * 60_000;
/** So often the server is asked about an ending that it did not confirm. */
const MAX_ASKS = 3;
/** So many sets of traits are remembered. */
const MAX_PRINTS = 8;

interface Progress {
  /** `fingerprint` of the known person it belongs to. Left out until `identify`. */
  owner?: string;
  visitAt: number;
  seenAt: number;
  flows: Record<string, Entry>;
  items?: Items;
  /** When the server last gave the progress of the owner. */
  syncedAt?: number;
  /** `printOf` the sets of traits it has, with a space between them. */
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

/**
 * A fingerprint of the names of the traits and one of all of them, in any order. None without traits: they change
 * nothing on the server.
 */
const printOf = (traits: Traits) => {
  const entries = Object.entries(traits).sort(([a], [b]) => (a < b ? -1 : 1));
  if (!entries.length) return undefined;
  return `${fingerprint(JSON.stringify(entries.map(([name]) => name)))}:${fingerprint(JSON.stringify(entries))}`;
};

/**
 * One set for each group of names, so that a page that gives its traits in two calls has both. A set that changed
 * makes the others out of date: they may hold the old value.
 */
function withPrint(stored: string | undefined, traits: Traits): string | undefined {
  const print = printOf(traits);
  const prints = stored?.split(' ') ?? [];
  if (!print || prints.includes(print)) return stored;
  const names = print.slice(0, print.indexOf(':') + 1);
  return [...(prints.some((other) => other.startsWith(names)) ? [] : prints), print].slice(-MAX_PRINTS).join(' ');
}

/** What one of the keys of `keptName` says. */
type Kept = { flowId: string } & ({ itemId: string; told: boolean } | { itemId?: never; state: FlowHistory['state']; shownAt: number; endedAt?: number });

/** Puts back what another tab wrote over. */
function restore(progress: Progress, kept: Kept): void {
  const { flowId } = kept;
  if (kept.itemId !== undefined) {
    const items = progress.items?.[flowId];
    const told = !!items?.[kept.itemId] || kept.told;
    progress.items = { ...progress.items, [flowId]: { ...items, [kept.itemId]: told } };
    return;
  }
  const { state, shownAt, endedAt } = kept;
  let entry = progress.flows[flowId];
  if (!entry || isFurther(state, entry.state)) {
    // An ending put back may be one the server has not heard of.
    entry = { ...entry, state, shownAt, ...(endedAt !== undefined && { endedAt, unconfirmed: true, asked: 0 }) };
  } else if (state === entry.state && endedAt !== undefined && endedAt > (entry.endedAt ?? 0)) {
    // Ended again, such as dismissed: `repeat` asks when that was last.
    entry = { ...entry, endedAt };
  }
  progress.flows[flowId] = { ...entry, shownAt: Math.max(entry.shownAt, shownAt) };
}

export type ProgressStore = ReturnType<typeof createProgressStore>;

/** What the person already saw, in this browser and, once identified, on the server. Shared by the tabs. */
export function createProgressStore(projectKey: string) {
  const key = `fnara:${projectKey}:progress`;
  /**
   * `fingerprint` of the person who signed in last. Apart from the progress, which a tab can write over with a copy
   * that names nobody: then the next person would take it for their own.
   */
  const ownerKey = `fnara:${projectKey}:owner`;
  /** A new value after each key that `keep` writes. */
  const stampKey = `fnara:${projectKey}:kept`;
  const empty = (): Progress => ({ visitAt: 0, seenAt: 0, flows: {} });
  /**
   * Tabs rewrite `key` as a whole, and nothing stops one from writing over what another has just written. So each
   * thing the person did also has a key of its own, which the other writes leave alone.
   */
  const keptPrefix = `${key}:`;
  const keptName = (flowId: string, what: FlowHistory['state'] | `item:${string}`) => `${keptPrefix}${flowId}:${what}`;
  /** For when storage is blocked or full. */
  let memory = empty();
  /** The last write failed: what is in storage is older than `memory`. */
  let unsaved = false;
  /**
   * The progress and the stamp as this tab last saw them. While both are the same, `memory` holds all the keys:
   * going through every name in storage at each read would slow down each event.
   */
  let seen: string | null | undefined;
  let seenStamp: string | null | undefined;

  /** After `write`: who sees the new stamp also finds the key. */
  function keep(flowId: string, what: FlowHistory['state'] | `item:${string}`, value: object): void {
    storage.set(keptName(flowId, what), JSON.stringify(value));
    storage.set(stampKey, `${Math.random()}`);
  }

  function readKept(): (Kept & { name: string })[] {
    return storage.keys(keptPrefix).flatMap<Kept & { name: string }>((name) => {
      const [flowId, what, itemId] = name.slice(keptPrefix.length).split(':') as [string, string, string?];
      try {
        const value = JSON.parse(storage.get(name)!) as object;
        const of = itemId === undefined ? { state: what } : { itemId };
        return [{ ...value, ...of, flowId, name } as Kept & { name: string }];
      } catch {
        return []; // Not ours.
      }
    });
  }

  /** What the server, or another person signing in, takes back must not be put back. */
  function forget(isGone: (kept: Kept) => boolean = () => true): void {
    for (const kept of readKept()) if (isGone(kept)) storage.remove(kept.name);
  }

  /** From storage each time: another tab may have written. */
  function read(): Progress {
    if (unsaved) return memory;
    const raw = storage.get(key);
    // Another tab that adds a key changes the stamp, and one that writes over the progress changes that.
    const stamp = storage.get(stampKey);
    if (raw === seen && stamp === seenStamp) return memory;
    try {
      const stored = JSON.parse(raw ?? 'null') as Progress | null;
      if (stored?.flows) memory = stored;
    } catch {
      // Not ours. The next write replaces it.
    }
    for (const kept of readKept()) restore(memory, kept);
    seen = raw;
    seenStamp = stamp;
    return memory;
  }

  function write(progress: Progress): void {
    memory = progress;
    const raw = JSON.stringify(progress);
    unsaved = !storage.set(key, raw);
    // Not the stamp: what another tab added since the last read is still to be found.
    if (!unsaved) seen = raw;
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
      const entry: Entry = {
        shownAt: now,
        ...before,
        state: next,
        ...(next !== 'started' && next !== before?.state && { unconfirmed: true, asked: 0 }),
        ...(state === 'started' ? { shownAt: now } : { endedAt: now }),
      };
      progress.flows[flowId] = entry;
      write(progress);
      keep(flowId, next, { shownAt: entry.shownAt, endedAt: entry.endedAt });
    },
    /** Finished items of a checklist, and whether each was reported. */
    items: (flowId: string): Record<string, boolean> => read().items?.[flowId] ?? {},
    tick(flowId: string, itemId: string, told: boolean): void {
      const progress = read();
      write({ ...progress, items: { ...progress.items, [flowId]: { ...progress.items?.[flowId], [itemId]: told } } });
      keep(flowId, `item:${itemId}`, { told });
    },
    /** Keeps what the person did before they signed in, unless it was someone else. Returns true when it was. */
    identify(personId: string): boolean {
      const owner = fingerprint(personId);
      const progress = read();
      const last = storage.get(ownerKey) ?? progress.owner;
      const isOther = (last !== undefined && last !== owner) || (progress.owner !== undefined && progress.owner !== owner);
      storage.set(ownerKey, owner);
      if (!isOther && progress.owner === owner) return false;
      if (isOther) forget();
      write({ ...(isOther ? empty() : progress), owner });
      return isOther;
    },
    /** The server has given the progress of this person before. */
    isSynced: () => (read().syncedAt ?? Infinity) <= Date.now(),
    /** Has the server not heard of the person in this visit, or not of these traits, or not confirmed an ending? */
    isStale(traits: Traits, now: number): boolean {
      const { syncedAt, traits: sent, flows } = read();
      const print = printOf(traits);
      return (
        syncedAt === undefined ||
        // Later than now: the clock was set back, so it says nothing.
        syncedAt > now ||
        syncedAt < activeAt(now).visitAt ||
        (print !== undefined && !sent?.split(' ').includes(print)) ||
        Object.values(flows).some(({ unconfirmed, sentAt, asked = 0 }) => unconfirmed && sentAt !== undefined && asked < MAX_ASKS)
      );
    },
    /** Takes in what the server answered about this person. `unsent`: flows with events that have not left yet. */
    merge(personId: string, server: FlowProgress[], unsent: Set<string>, traits: Traits, askedAt: number): void {
      const now = Date.now();
      const progress = activeAt(now);
      if (progress.owner !== fingerprint(personId)) return;
      const { flows, items } = mergeFlows(progress.flows, server, unsent, askedAt, progress.items);
      for (const entry of Object.values(flows)) {
        if (entry.unconfirmed && entry.sentAt !== undefined) entry.asked = (entry.asked ?? 0) + 1;
      }
      // Only what was read above and the server takes back: another tab may have added a key just now.
      forget((kept) => {
        const { flowId } = kept;
        if (kept.itemId !== undefined) return progress.items?.[flowId]?.[kept.itemId] !== undefined && items[flowId]?.[kept.itemId] === undefined;
        const had = progress.flows[flowId];
        return !!had && !isFurther(kept.state, had.state) && (!flows[flowId] || isFurther(kept.state, flows[flowId].state));
      });
      const prints = withPrint(progress.traits, traits);
      write({ ...progress, flows, items, syncedAt: now, ...(prints && { traits: prints }) });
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
      seen = undefined;
      storage.remove(key);
      storage.remove(ownerKey);
      storage.remove(stampKey);
      forget();
    },
  };
}
