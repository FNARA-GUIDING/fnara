import type { UpdateReaction } from '@fnara/contracts';
import { newId } from '../core/new-id';

const KEY = 'fnara.reader';

/** What this browser keeps of somebody who reads a public page: a random id, and their reactions by update. */
interface Reader {
  id: string;
  reactions: Record<string, UpdateReaction>;
}

let reader: Reader | undefined;

function read(): Reader {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Reader | null;
    if (typeof stored?.id === 'string' && typeof stored.reactions === 'object') return stored;
  } catch {
    // Blocked, or not ours. Then it lasts as long as the page.
  }
  return (reader ??= { id: newId(), reactions: {} });
}

export const visitorId = () => read().id;
export const reactionTo = (updateId: string): UpdateReaction | null => read().reactions[updateId] ?? null;

/** Only what the API has. */
export function keepReaction(updateId: string, reaction: UpdateReaction | null): void {
  const { id, reactions } = read();
  const others = Object.fromEntries(Object.entries(reactions).filter(([key]) => key !== updateId));
  reader = { id, reactions: reaction ? { ...others, [updateId]: reaction } : others };
  try {
    localStorage.setItem(KEY, JSON.stringify(reader));
  } catch {
    // Kept in `reader`.
  }
}
