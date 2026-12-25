import type { Block, TourStep } from '@fnara/contracts';
import { newId } from '../../core/new-id';

/** The most that `tourContentSchema` takes. It also asks for at least one. */
export const MAX_STEPS = 50;

/** A centered card with a Next button: it can be published without an element, once its texts are written. */
export const newStep = (): TourStep => ({
  id: newId(),
  placement: 'center',
  size: 'medium',
  dim: true,
  advance: { type: 'button' },
  onMissing: 'wait',
  blocks: [
    { type: 'heading', id: newId(), text: '' },
    { type: 'text', id: newId(), text: '' },
    { type: 'button', id: newId(), label: 'Next', style: 'primary', action: { type: 'next' } },
  ],
});

/** Everything the step holds, under new ids. */
export function copyStep(step: TourStep): TourStep {
  const copy = structuredClone(step);
  // An old draft can be without blocks.
  return { ...copy, id: newId(), blocks: (copy.blocks ?? []).map((block) => ({ ...block, id: newId() })) };
}

/** What a control changes in a step, worked out from the step as it is now: the one on the page can be a moment old. */
export type StepChange = (step: TourStep) => Partial<TourStep>;

/** Every other field of the step, and every other step, stays as it is. */
export const changeStep = (steps: TourStep[], id: string, change: StepChange): TourStep[] =>
  // What is `undefined` is left out of the step, as it is in the saved draft.
  steps.map((step) => (step.id === id ? (Object.fromEntries(Object.entries({ ...step, ...change(step) }).filter(([, value]) => value !== undefined)) as unknown as TourStep) : step));

export const insertStep = (steps: TourStep[], index: number, step: TourStep): TourStep[] => [...steps.slice(0, index), step, ...steps.slice(index)];

export const moveStep = (steps: TourStep[], from: number, to: number): TourStep[] => insertStep(steps.filter((_, index) => index !== from), to, steps[from]!);

const textOf = (block: Block): string => {
  if (block.type === 'heading' || block.type === 'text') return block.text.trim();
  return block.type === 'button' ? block.label.trim() : '';
};

/** What a step is called in the list: its title, or else its first text. */
export function stepName({ blocks = [] }: TourStep): string {
  const written = (type: Block['type']) => blocks.filter((block) => block.type === type).map(textOf).find(Boolean);
  return written('heading') ?? written('text') ?? 'No text yet';
}
