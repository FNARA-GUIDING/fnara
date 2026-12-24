import type { FlowType, GuideDraft } from '@fnara/contracts';
import { describeChanges } from './changes.js';
import { STARTERS } from './starters.js';

/** What the change to a new guide of this type is called. */
function changed<T extends FlowType>(type: T, change: (draft: GuideDraft<T>) => void): string[] {
  const draft = structuredClone(STARTERS[type]) as GuideDraft<T>;
  change(draft);
  return describeChanges(type, STARTERS[type], draft);
}

describe('describeChanges', () => {
  it('says nothing when nothing changed', () => {
    for (const type of Object.keys(STARTERS) as FlowType[]) expect(changed(type, () => undefined)).toEqual([]);
  });

  it('ignores the order of fields', () => {
    const { targeting, content } = STARTERS.tour;
    const reversed = Object.fromEntries(Object.entries(content).reverse());
    expect(describeChanges('tour', { targeting, content }, { content: reversed, targeting })).toEqual([]);
  });

  it('names steps by their first text, and says what is different in them', () => {
    const changes = changed('tour', ({ content }) => {
      const [first] = content.steps;
      content.steps = [{ ...first!, id: 'new', blocks: [{ type: 'divider', id: 'line' }] }, { ...first!, size: 'large', dim: false }];
    });
    expect(changes).toEqual(['Added step 1', 'Changed step "Welcome": size, dimmed page']);
  });

  it('tells removing and moving apart', () => {
    const { targeting, content } = STARTERS.survey;
    const [recommend, reason] = content.questions;
    const extra = { id: 'extra', type: 'text' as const, title: `Long ${'x'.repeat(80)}`, required: false };
    const live = { targeting, content: { ...content, questions: [recommend, extra, reason] } };
    const without = { targeting, content: { ...content, questions: [recommend, reason] } };
    const moved = { targeting, content: { ...content, questions: [reason, recommend] } };
    expect(describeChanges('survey', live, without)).toEqual([`Removed question "Long ${'x'.repeat(54)}…"`]);
    expect(describeChanges('survey', without, moved)).toEqual(['Changed the order of the questions']);
  });

  it('describes the guide itself, also one without a list', () => {
    expect(changed('tour', ({ content }) => (content.showBack = false))).toEqual(['Changed the guide: Back button']);
    expect(changed('announcement', ({ content }) => Object.assign(content, { size: 'large', dismissible: false }))).toEqual([
      'Changed the guide: size, whether it can be closed',
    ]);
  });

  it('describes audience and timing, both dates as one', () => {
    const changes = changed('tour', ({ targeting }) => {
      targeting.people.rules.push({ trait: 'plan', op: 'is', value: 'pro' });
      targeting.startsAt = '2026-01-01T00:00:00Z';
      targeting.endsAt = '2026-02-01T00:00:00Z';
    });
    expect(changes).toEqual(['Changed who sees it', 'Changed the start or end date']);
  });

  it('copes with a version from before the contracts', () => {
    expect(describeChanges('tour', {}, STARTERS.tour)).toContain('Added step "Welcome"');
  });
});
