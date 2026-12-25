import type { ProductUpdate, Release } from '@fnara/contracts';
import type { PlayerContext } from './players.js';

/** An older one is not marked as new: a person who comes for the first time did not miss it. */
const NEW_FOR_MS = 30 * 24 * 3_600_000;

/** Newest first. A release can hold some for later. */
export const publishedUpdates = ({ updates }: Release): ProductUpdate[] =>
  updates.filter(({ publishAt }) => Date.parse(publishAt) <= Date.now()).sort((a, b) => Date.parse(b.publishAt) - Date.parse(a.publishAt));

export type News = ReturnType<typeof createNews>;

/** Which updates the person did not see yet, in this browser. */
export function createNews(context: PlayerContext) {
  const updates = publishedUpdates(context.release);
  const seen = new Set(context.opened);
  const isRecent = ({ publishAt }: ProductUpdate) => Date.now() - Date.parse(publishAt) < NEW_FOR_MS;
  const isNew = (update: ProductUpdate) => isRecent(update) && !seen.has(update.id);
  return {
    updates,
    isNew,
    count: () => updates.filter(isNew).length,
    /** The list was on view. */
    see(): void {
      if (!updates.some(isNew)) return;
      for (const { id } of updates) seen.add(id);
      // Each id is an entry in the storage of the site. The old ones go: they never count as new again.
      context.saveOpened([]);
      context.saveOpened(updates.filter(isRecent).map(({ id }) => id));
    },
  };
}
