import type { TourStep } from '@fnara/contracts';
import { tourStepSchema } from '@fnara/contracts/schemas';
import type { StepProblems } from './step-settings.types';

/**
 * What the check before publishing says about how the parts of a step go together. Its rules and its words, so there is
 * no second copy here. What is only unfinished, such as an empty field, is said at the field.
 */
export function stepProblems(step: TourStep): StepProblems {
  const issues = tourStepSchema.safeParse(step).error?.issues.filter(({ code }) => code === 'custom') ?? [];
  const of = (part: keyof StepProblems) => issues.find(({ path }) => path.length === 1 && path[0] === part)?.message;
  return { element: of('element'), blocks: of('blocks') };
}
