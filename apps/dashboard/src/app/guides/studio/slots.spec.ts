import type { ElementTarget, StudioSlot } from '@fnara/contracts';
import { describe, expect, it } from 'vitest';
import type { Draft } from '../guide-editor';
import { elementAt, withElement, withSlot } from './slots';

const element = (value: string): ElementTarget => ({ selectors: [{ kind: 'css', value }], grade: 'stable' });
const draft = () =>
  ({
    targeting: { trigger: { type: 'click', element: element('#trigger') } },
    content: {
      steps: [{ id: 's', placement: 'center', reveal: { action: 'click', element: element('#menu') }, skipWhen: { is: 'present', element: element('#done') } }],
      hotspots: [{ id: 'h', element: element('#spot') }],
      items: [{ id: 'i', doneWhen: { type: 'element_clicked', element: element('#item') } }],
    },
  }) as unknown as Draft;

const SLOTS: StudioSlot[] = [
  { kind: 'trigger' },
  { kind: 'step', stepId: 's', field: 'element' },
  { kind: 'step', stepId: 's', field: 'reveal' },
  { kind: 'step', stepId: 's', field: 'skipWhen' },
  { kind: 'hotspot', hotspotId: 'h' },
  { kind: 'item', itemId: 'i' },
];

describe('studio slots', () => {
  it.each(SLOTS)('changes only the element of %o, in a copy', (slot) => {
    const before = draft();
    const after = withElement(before, slot, element('#new'))!;
    expect(elementAt(after, slot)).toEqual(element('#new'));
    expect(before).toEqual(draft());
    // Put back, everything is as it was.
    const back = withSlot(after, slot, before)!;
    expect(back).toEqual(slot.kind === 'step' && slot.field === 'element' ? { ...draft(), content: { ...(draft().content as object), steps: (back.content as { steps: unknown }).steps } } : draft());
    expect(elementAt(back, slot)).toEqual(elementAt(before, slot));
  });

  it('takes the placement of a step with its element', () => {
    const slot: StudioSlot = { kind: 'step', stepId: 's', field: 'element' };
    const picked = withElement(draft(), slot, element('#new'))! as unknown as { content: { steps: { placement: string }[] } };
    picked.content.steps[0]!.placement = 'auto';
    const merged = withSlot(draft(), slot, picked as unknown as Draft) as unknown as typeof picked;
    expect(merged.content.steps[0]!.placement).toBe('auto');
  });

  it.each<StudioSlot>([
    { kind: 'step', stepId: 'gone', field: 'element' },
    { kind: 'hotspot', hotspotId: 'gone' },
    { kind: 'item', itemId: 'gone' },
  ])('has no place for %o', (slot) => {
    expect(withElement(draft(), slot, element('#new'))).toBeUndefined();
    expect(withSlot(draft(), slot, draft())).toBeUndefined();
  });

  it('has no place in a trigger that does not start on an element', () => {
    expect(withElement({ targeting: { trigger: { type: 'page_load' } } } as unknown as Draft, { kind: 'trigger' }, element('#new'))).toBeUndefined();
  });
});
