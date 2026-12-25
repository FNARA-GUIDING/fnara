import type { ItemProblems } from '@fnara/contracts';
import type { Settled } from './publish.types';

/**
 * Publishing is all or nothing, so this leaves out the picked items that have a problem and checks the rest again: without
 * them, others can get one, for example a button that starts a guide which is now not published with it.
 */
export async function settle(ids: string[], check: (ids: string[]) => Promise<ItemProblems[]>): Promise<Settled> {
  const problems = new Map<string, ItemProblems>();
  let ready = ids;
  while (ready.length > 0) {
    const found = await check(ready);
    for (const item of found) if (ids.includes(item.itemId)) problems.set(item.itemId, item);
    const bad = new Set(found.map(({ itemId }) => itemId));
    const rest = ready.filter((id) => !bad.has(id));
    // Nothing to leave out any more. What is still found is about items that were not picked.
    if (rest.length === ready.length) return { ready: found.length ? [] : ready, problems, others: found.filter(({ itemId }) => !ids.includes(itemId)) };
    ready = rest;
  }
  return { ready, problems, others: [] };
}
