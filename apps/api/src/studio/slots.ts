import type { ElementTarget, FlowType, StudioSlot } from '@fnara/contracts';

/** A draft may be unfinished, and ones from before the contracts can lack any part. */
interface Parts {
  targeting?: { trigger?: { type?: string; element?: unknown } };
  content?: {
    steps?: { id: string; element?: unknown; placement?: string; reveal?: { element?: unknown }; skipWhen?: { element?: unknown } }[];
    hotspots?: { id: string; element?: unknown }[];
    items?: { id: string; doneWhen?: { type?: string; element?: unknown } }[];
  };
}

/**
 * A copy of the draft with the element of the slot changed, and nothing else, except that a centered step that pointed at
 * nothing gets the placement `auto`. Undefined when the guide has no such slot (any more).
 */
export function setElement(type: FlowType, draft: object, slot: StudioSlot, element: ElementTarget): object | undefined {
  const copy = structuredClone(draft) as Parts;
  const { targeting, content } = copy;
  if (slot.kind === 'trigger') {
    const trigger = targeting?.trigger;
    if (trigger?.type !== 'click' && trigger?.type !== 'element') return undefined;
    trigger.element = element;
  } else if (slot.kind === 'hotspot') {
    const hotspot = type === 'hotspot' ? content?.hotspots?.find(({ id }) => id === slot.hotspotId) : undefined;
    if (!hotspot) return undefined;
    hotspot.element = element;
  } else if (slot.kind === 'item') {
    const item = type === 'checklist' ? content?.items?.find(({ id }) => id === slot.itemId) : undefined;
    if (item?.doneWhen?.type !== 'element_clicked') return undefined;
    item.doneWhen.element = element;
  } else {
    const step = type === 'tour' ? content?.steps?.find(({ id }) => id === slot.stepId) : undefined;
    if (!step) return undefined;
    if (slot.field === 'element') {
      const pointed = (step.element as Partial<ElementTarget> | undefined)?.selectors?.length;
      step.element = element;
      // A centered step that pointed at nothing now points at something. One that had an element is centered on purpose.
      if (!pointed && step.placement === 'center') step.placement = 'auto';
    } else {
      const part = step[slot.field];
      if (!part) return undefined;
      part.element = element;
    }
  }
  return copy;
}
