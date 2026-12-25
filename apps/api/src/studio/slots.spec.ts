import type { ElementTarget, StudioSlot } from '@fnara/contracts';
import { checkGuideDraft } from '@fnara/contracts/schemas';
import { STARTERS } from '../guides/starters.js';
import { setElement } from './slots.js';

const picked: ElementTarget = { selectors: [{ kind: 'testid', value: 'save' }], grade: 'stable' };
const old: ElementTarget = { selectors: [], grade: 'missing' };

/** A draft of each type with every slot it can have. */
function drafts() {
  const trigger = { type: 'click', element: old } as const;
  const tour = structuredClone(STARTERS.tour);
  Object.assign(tour.content.steps[0]!, { reveal: { action: 'hover', element: old }, skipWhen: { is: 'absent', element: old } });
  const checklist = structuredClone(STARTERS.checklist);
  checklist.content.items[0]!.doneWhen = { type: 'element_clicked', element: old };
  const hotspot = structuredClone(STARTERS.hotspot);
  tour.targeting.trigger = trigger;
  return { tour, checklist, hotspot };
}

/** A draft, loose enough to take apart. */
type Loose = Record<string, Record<string, unknown> & { steps: Part[]; hotspots: Part[]; items: Part[]; trigger: Part }>;
type Part = Record<string, unknown> & { element?: unknown; reveal?: Part; skipWhen?: Part; doneWhen?: Part; placement?: string; id?: string };
const loose = (draft: object) => draft as Loose;

const slots: ['tour' | 'checklist' | 'hotspot', StudioSlot, (draft: Loose) => unknown][] = [
  ['tour', { kind: 'trigger' }, (d) => d.targeting!.trigger.element],
  ['tour', { kind: 'step', stepId: 'welcome', field: 'element' }, (d) => d.content!.steps[0]!.element],
  ['tour', { kind: 'step', stepId: 'welcome', field: 'reveal' }, (d) => d.content!.steps[0]!.reveal!.element],
  ['tour', { kind: 'step', stepId: 'welcome', field: 'skipWhen' }, (d) => d.content!.steps[0]!.skipWhen!.element],
  ['hotspot', { kind: 'hotspot', hotspotId: 'first' }, (d) => d.content!.hotspots[0]!.element],
  ['checklist', { kind: 'item', itemId: 'first' }, (d) => d.content!.items[0]!.doneWhen!.element],
];

describe('the element of a slot', () => {
  it.each(slots)('is set, and nothing else changes: %s %o', (type, slot, read) => {
    const draft = drafts()[type];
    const before = structuredClone(draft);
    const after = setElement(type, draft, slot, picked)!;
    expect(read(loose(after))).toEqual(picked);
    expect(draft).toEqual(before);
    expect(checkGuideDraft(type, after)).toEqual([]);
    // Putting the old element back gives the old draft, apart from a centered step that now points at something.
    const restored = loose(setElement(type, after, slot, old)!);
    if (slot.kind === 'step' && slot.field === 'element') {
      expect(loose(after).content!.steps[0]!.placement).toBe('auto');
      delete restored.content!.steps[0]!.element;
      restored.content!.steps[0]!.placement = 'center';
    }
    expect(restored).toEqual(before);
  });

  it('keeps the placement of a step that is not centered, and leaves other steps alone', () => {
    const draft = drafts().tour;
    const [first] = draft.content.steps;
    draft.content.steps = [{ ...first!, placement: 'left' }, { ...first!, id: 'other' }];
    const after = setElement('tour', draft, { kind: 'step', stepId: 'welcome', field: 'element' }, picked) as typeof draft;
    expect(after.content.steps.map((step) => [step.placement, step.element])).toEqual([['left', picked], ['center', undefined]]);
  });

  it.each([
    ['had an element', { selectors: [{ kind: 'css', value: '#old' }], grade: 'fragile' }, 'center'],
    ['had one without selectors', old, 'auto'],
    ['had none', undefined, 'auto'],
  ] as const)('a centered step that %s', (_, element, placement) => {
    const draft = drafts().tour;
    Object.assign(draft.content.steps[0]!, { placement: 'center', element });
    const after = setElement('tour', draft, { kind: 'step', stepId: 'welcome', field: 'element' }, picked)!;
    expect(loose(after).content!.steps[0]).toMatchObject({ element: picked, placement });
  });

  it.each(slots)('has no place in a guide that lost it: %s %o', (type, slot) => {
    const draft = drafts()[type];
    const { targeting, content } = loose(draft);
    if (slot.kind === 'trigger') targeting!.trigger = { type: 'page_load' };
    else if (slot.kind === 'step' && slot.field !== 'element') delete content!.steps[0]![slot.field];
    else if (slot.kind === 'step') content!.steps[0]!.id = 'renamed';
    else if (slot.kind === 'hotspot') content!.hotspots = [];
    else content!.items[0]!.doneWhen = { type: 'item_clicked' };
    expect(setElement(type, draft, slot, picked)).toBeUndefined();
    // Nor in a draft that lacks whole parts.
    expect(setElement(type, {}, slot, picked)).toBeUndefined();
  });

  it('belongs to one type of guide', () => {
    const all = drafts();
    for (const [type, slot] of slots) {
      if (slot.kind === 'trigger') continue;
      for (const other of (['tour', 'checklist', 'hotspot'] as const).filter((t) => t !== type)) {
        expect(setElement(other, all[type], slot, picked)).toBeUndefined();
      }
    }
  });
});
