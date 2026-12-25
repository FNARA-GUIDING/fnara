import type { TourStep } from '@fnara/contracts';

/** What was switched off in a step, so that switching it on again brings it back. */
export type Kept = Map<string, Partial<Pick<TourStep, 'element' | 'placement' | 'reveal' | 'skipWhen'>> & { minLength?: number; /** Whether `reveal` was on when the element was taken away. */ opened?: boolean }>;

/** Words of the contract about what cannot work together in a step, by the part of the step they are about. */
export interface StepProblems {
  element?: string;
  blocks?: string;
}
