import type { PersonGuide } from '@fnara/contracts';
import { ago } from '../time';

/** What the person did with a guide. */
export function progressText({ progress, type }: Pick<PersonGuide, 'progress' | 'type'>): string {
  if (!progress) return 'Not seen yet';
  const { state, timesShown, lastShownAt, completedAt, completedItems } = progress;
  const times = timesShown === 1 ? 'seen once' : `seen ${timesShown} times`;
  const items = type === 'checklist' && state !== 'completed' && completedItems.length ? `, ${completedItems.length} ${completedItems.length === 1 ? 'item' : 'items'} done` : '';
  const did = state === 'completed' ? `Completed ${ago(completedAt ?? lastShownAt)}` : `${state === 'dismissed' ? 'Closed' : 'Started'}, last seen ${ago(lastShownAt)}`;
  return `${did}, ${times}${items}`;
}
