import type { TourStep } from '@fnara/contracts';
import { newStep } from '../steps';
import { stepProblems } from './step-problems';

const element = { selectors: [{ kind: 'css' as const, value: '#a' }], grade: 'fragile' as const };

describe('what cannot work together in a step', () => {
  const step = (change: Partial<TourStep>): TourStep => ({ ...newStep(), ...change });

  it('is nothing for a new step, and nothing for what is only unfinished', () => {
    const unfinished = step({ element: { selectors: [], grade: 'missing' }, blocks: [{ type: 'heading', id: 'a', text: '' }, ...newStep().blocks.slice(2)] });
    for (const fine of [step({}), unfinished]) expect(stepProblems(fine)).toEqual({ element: undefined, blocks: undefined });
  });

  it('is about the element when a step without one needs it', () => {
    expect(stepProblems(step({ advance: { type: 'click' } })).element).toMatch(/do without an element/);
    expect(stepProblems(step({ placement: 'top' })).element).toMatch(/do without an element/);
    expect(stepProblems(step({ element, advance: { type: 'click' } })).element).toBeUndefined();
  });

  it('is about the blocks when no button leads on', () => {
    expect(stepProblems(step({ blocks: [] })).blocks).toMatch(/Add a button/);
    expect(stepProblems(step({ element, blocks: [], advance: { type: 'click' }, onMissing: 'center' })).blocks).toMatch(/when the element is missing/);
    expect(stepProblems(step({ element, blocks: [], advance: { type: 'click' } })).blocks).toBeUndefined();
  });
});
