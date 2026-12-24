import type { FlowProgress } from '@fnara/contracts';
import type { FlowHistory } from '@fnara/targeting';

/** The server stores events a moment after it takes them. What left this recently may not be in its answer. */
const ON_THE_WAY_MS = 60_000;
const ORDER = ['started', 'dismissed', 'completed'];

export interface Entry extends FlowHistory {
  /** The server is known to have an entry for this flow. */
  synced?: boolean;
  /** It ended here, and the server has not said that it knows. */
  unconfirmed?: boolean;
  /** How often the server answered since it ended, without confirming. */
  asked?: number;
  /** When an event about it last left the browser. */
  sentAt?: number;
}

/** Finished checklist items by flow id. True: it was reported, so the server has it or will get it. */
export type Items = Record<string, Record<string, boolean>>;

export const isFurther = (a: FlowHistory['state'], b: FlowHistory['state']) => ORDER.indexOf(a) > ORDER.indexOf(b);

/**
 * The furthest state wins. But once the server is known to have had an entry, and nothing about the flow is still on
 * the way, its answer rules: a missing entry means that someone reset the guide, and it is forgotten here too.
 * A finished or dismissed guide that the server never confirmed stays so: the event may have been lost.
 * The server is asked once a visit, so a reset is followed from the next visit, not from the next page.
 */
export function mergeFlows(
  local: Record<string, Entry>,
  server: FlowProgress[],
  unsent: Set<string>,
  askedAt: number,
  localItems: Items = {},
): { flows: Record<string, Entry>; items: Items } {
  const now = Math.max(Date.now(), askedAt);
  const isOnTheWay = (id: string) => {
    const sentAt = local[id]?.sentAt;
    // A time later than now says nothing: the clock was set back.
    return unsent.has(id) || (sentAt !== undefined && sentAt <= now && sentAt > askedAt - ON_THE_WAY_MS);
  };
  const rules = (id: string) => !!local[id]?.synced && !local[id]!.unconfirmed && !isOnTheWay(id);
  const answered = new Set(server.map(({ flowId }) => flowId));
  const flows = Object.fromEntries(Object.entries(local).filter(([id]) => answered.has(id) || !rules(id)));
  // Forgotten together with the guide. Without an entry they only wait for the list to show.
  const items = Object.fromEntries(Object.entries(localItems).filter(([id]) => flows[id] || !local[id]));
  for (const { flowId, state, lastShownAt, completedItems } of server) {
    const mine = local[flowId];
    const next = mine && !rules(flowId) && isFurther(mine.state, state) ? mine.state : state;
    const entry: Entry = { ...mine, state: next, shownAt: Math.max(mine?.shownAt ?? 0, lastShownAt), synced: true };
    if (next === state) delete entry.unconfirmed;
    if (next === 'started') delete entry.endedAt;
    else entry.endedAt = (mine?.state === next && mine.endedAt) || lastShownAt;
    flows[flowId] = entry;
    const mineToo = Object.entries(items[flowId] ?? {}).filter(([, told]) => !told || !rules(flowId));
    if (completedItems.length || mineToo.length) items[flowId] = { ...Object.fromEntries(mineToo), ...Object.fromEntries(completedItems.map((id) => [id, true])) };
    else delete items[flowId];
  }
  return { flows, items };
}
