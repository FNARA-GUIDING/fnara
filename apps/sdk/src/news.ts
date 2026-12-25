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
  const isNew = ({ id, publishAt }: ProductUpdate) => !seen.has(id) && Date.now() - Date.parse(publishAt) < NEW_FOR_MS;
  return {
    updates,
    isNew,
    count: () => updates.filter(isNew).length,
    /** The list was on view. */
    see(): void {
      if (!updates.some(isNew)) return;
      const ids = updates.map(({ id }) => id);
      for (const id of ids) seen.add(id);
      // Without those that left the release, so that it does not grow.
      context.saveOpened(ids);
    },
  };
}
