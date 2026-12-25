import type { TourStep } from '@fnara/contracts';
import { checkGuideDraft, finishedGuideSchemas } from '@fnara/contracts/schemas';
import { copyStep, moveStep, newStep, stepName } from './steps';

const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const draft = (steps: TourStep[]) => ({ targeting, content: { showProgress: true, showBack: true, steps } });

describe('tour steps', () => {
  it('makes a new step that can be saved, and published once its texts are written', () => {
    const step = newStep();
    expect(checkGuideDraft('tour', draft([step, newStep()]))).toEqual([]);
    const written = { ...step, blocks: step.blocks.map((block) => (block.type === 'heading' || block.type === 'text' ? { ...block, text: 'Hello' } : block)) };
    expect(finishedGuideSchemas.tour.safeParse(draft([written])).success).toBe(true);
  });

  it('copies everything under new ids, and leaves the original alone', () => {
    const step = { ...newStep(), reveal: { action: 'click' as const, element: { selectors: [], grade: 'missing' as const } } };
    const copy = copyStep(step);
    expect(copy.id).not.toBe(step.id);
    expect(copy.reveal).toEqual(step.reveal);
    expect(copy.reveal).not.toBe(step.reveal);
    expect(copy.blocks.map((block) => block.id)).not.toContain(step.blocks[0]!.id);
    expect(checkGuideDraft('tour', draft([step, copy]))).toEqual([]);
  });

  it('moves a step to another place', () => {
    const [a, b, c] = [newStep(), newStep(), newStep()];
    expect(moveStep([a, b, c], 0, 2)).toEqual([b, c, a]);
    expect(moveStep([a, b, c], 2, 0)).toEqual([c, a, b]);
  });

  it('calls a step by its title, else by its first text', () => {
    const step = newStep();
    expect(stepName(step)).toBe('No text yet');
    const body = { type: 'text' as const, id: 't', text: 'Body' };
    expect(stepName({ ...step, blocks: [body] })).toBe('Body');
    expect(stepName({ ...step, blocks: [body, { type: 'heading', id: 'h', text: 'Title' }] })).toBe('Title');
    expect(stepName({ ...step, blocks: undefined as unknown as TourStep['blocks'] })).toBe('No text yet');
  });
});
