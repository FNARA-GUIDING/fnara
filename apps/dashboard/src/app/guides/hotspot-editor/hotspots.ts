import type { Hotspot } from '@fnara/contracts';
import { hotspotSchema } from '@fnara/contracts/schemas';
import { newId } from '../../core/new-id';
import { noElement } from '../../ui/element-input/element-input';

/** The most that `hotspotContentSchema` takes. */
export const MAX_HOTSPOTS = 30;

export const newHotspot = (): Hotspot => ({
  id: newId(),
  element: noElement(),
  style: 'dot',
  side: 'right',
  openOn: 'click',
  keepAfterOpen: false,
  blocks: [
    { type: 'heading', id: newId(), text: '' },
    { type: 'text', id: newId(), text: '' },
  ],
});

export function copyHotspot(spot: Hotspot): Hotspot {
  const copy = structuredClone(spot);
  // An old draft can be without blocks.
  return { ...copy, id: newId(), blocks: (copy.blocks ?? []).map((block) => ({ ...block, id: newId() })) };
}

/** Its title, or else its first text. */
export function hotspotName({ blocks = [] }: Hotspot): string {
  const written = (type: 'heading' | 'text') => blocks.flatMap((block) => (block.type === type && block.text.trim() ? [block.text.trim()] : []))[0];
  return written('heading') ?? written('text') ?? 'No text yet';
}

/** In a few words, what the check before publishing would refuse. */
export function hotspotProblem(spot: Hotspot): string | undefined {
  const issues = hotspotSchema.safeParse(spot).error?.issues;
  if (!issues) return undefined;
  if (issues.some(({ path }) => path[0] === 'element')) return spot.element?.selectors?.some(({ value }) => value.trim()) ? 'Element not finished' : 'No element yet';
  return 'Content not finished';
}
