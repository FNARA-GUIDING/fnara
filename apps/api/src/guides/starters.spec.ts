import type { FlowType } from '@fnara/contracts';
import { checkGuideDraft, finishedGuideSchemas, flowTypeSchema } from '@fnara/contracts/schemas';
import { STARTERS } from './starters.js';

describe('a new guide', () => {
  it.each(flowTypeSchema.options)('can be saved: %s', (type) => {
    expect(checkGuideDraft(type, STARTERS[type])).toEqual([]);
  });

  it('could be published as it is, except a hotspot without an element', () => {
    const problems = (type: FlowType) => finishedGuideSchemas[type].safeParse(STARTERS[type]).error?.issues.map((issue) => issue.path.join('.')) ?? [];
    for (const type of flowTypeSchema.exclude(['hotspot']).options) expect({ type, problems: problems(type) }).toEqual({ type, problems: [] });
    expect(problems('hotspot')).toEqual(['content.hotspots.0.element.selectors']);
  });
});
