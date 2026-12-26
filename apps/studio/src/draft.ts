/** What the studio reads from a draft, which can be unfinished and changed since the link was made. */
import type { ElementTarget, StudioElement, StudioGuide } from '@fnara/contracts';

export interface DraftParts {
  targeting?: { trigger?: { element?: ElementTarget } };
  content?: {
    steps?: { id: string; element?: ElementTarget; reveal?: { element?: ElementTarget }; skipWhen?: { element?: ElementTarget } }[];
    hotspots?: { id: string; element?: ElementTarget }[];
    items?: { id: string; title?: string; doneWhen?: { element?: ElementTarget } }[];
  };
}

/** The element the draft has where this session picks one. */
function elementOf({ guide, slot }: StudioGuide): ElementTarget | undefined {
  const { targeting, content } = guide.draft as DraftParts;
  if (slot.kind === 'trigger') return targeting?.trigger?.element;
  if (slot.kind === 'hotspot') return content?.hotspots?.find(({ id }) => id === slot.hotspotId)?.element;
  if (slot.kind === 'item') return content?.items?.find(({ id }) => id === slot.itemId)?.doneWhen?.element;
  const step = content?.steps?.find(({ id }) => id === slot.stepId);
  return slot.field === 'element' ? step?.element : step?.[slot.field]?.element;
}

/** Field by field: the database does not keep the order of the keys. */
const written = (element: StudioElement | ElementTarget) =>
  JSON.stringify(element.selectors.map((s) => [s.kind, s.value, s.kind === 'role' ? s.name : undefined]));

export function savedAt(guide: StudioGuide, element: StudioElement): boolean {
  // A draft can be unfinished: an element there can be without selectors.
  const saved = elementOf(guide);
  return !!saved?.selectors && written(saved) === written(element);
}
