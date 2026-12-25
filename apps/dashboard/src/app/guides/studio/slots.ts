import type { ElementTarget, StudioSlot } from '@fnara/contracts';
import type { Draft } from '../guide-editor';

/** What can hold an element. A step also has a placement, which a pick can change. */
interface Holder {
  element?: ElementTarget;
  placement?: string;
}

/** A draft may be unfinished, and ones from before the contracts can lack any part. */
interface Parts {
  targeting?: { trigger?: Holder & { type?: string } };
  content?: {
    steps?: (Holder & { id: string; reveal?: Holder; skipWhen?: Holder })[];
    hotspots?: (Holder & { id: string })[];
    items?: { id: string; doneWhen?: Holder & { type?: string } }[];
  };
}

/** Undefined when the draft has no such slot (any more). */
function holder(draft: Draft, slot: StudioSlot): Holder | undefined {
  const { targeting, content } = draft as Parts;
  switch (slot.kind) {
    case 'trigger': {
      const trigger = targeting?.trigger;
      return trigger?.type === 'click' || trigger?.type === 'element' ? trigger : undefined;
    }
    case 'hotspot':
      return content?.hotspots?.find(({ id }) => id === slot.hotspotId);
    case 'item': {
      const done = content?.items?.find(({ id }) => id === slot.itemId)?.doneWhen;
      return done?.type === 'element_clicked' ? done : undefined;
    }
    case 'step': {
      const step = content?.steps?.find(({ id }) => id === slot.stepId);
      return slot.field === 'element' ? step : step?.[slot.field];
    }
  }
}

export const elementAt = (draft: Draft, slot: StudioSlot): ElementTarget | undefined => holder(draft, slot)?.element;

function changed(draft: Draft, slot: StudioSlot, change: (held: Holder) => void): Draft | undefined {
  const copy = structuredClone(draft);
  const held = holder(copy, slot);
  if (!held) return undefined;
  change(held);
  return copy;
}

/** A copy of the draft with the element in the slot. Undefined when the draft has no such slot. */
export const withElement = (draft: Draft, slot: StudioSlot, element: ElementTarget): Draft | undefined => changed(draft, slot, (held) => (held.element = element));

/**
 * A copy of `draft` with the slot as `from` has it: the element, and the placement of a step, which the API changes with
 * it. Nothing else. Undefined when one of the two has no such slot.
 */
export function withSlot(draft: Draft, slot: StudioSlot, from: Draft): Draft | undefined {
  const source = holder(from, slot);
  if (!source) return undefined;
  return changed(draft, slot, (held) => {
    if (source.element) held.element = source.element;
    else delete held.element;
    if (source.placement) held.placement = source.placement;
  });
}
