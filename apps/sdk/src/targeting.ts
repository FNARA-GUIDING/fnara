import type { Flow, Release, Traits } from '@fnara/contracts';

/** What just happened, and to whom. */
export interface Situation {
  /** `identify`: the page is the same, the person or the traits are not. */
  cause: { type: 'page_load' } | { type: 'identify' } | { type: 'event'; name: string };
  url: string;
  traits: Traits;
}

/** Picks the flows that start by themselves now. Called after each page change, `identify` and `track`. */
export type ChooseFlows = (release: Release, situation: Situation) => Flow[];

/** The rules come with the targeting ticket (#19). Until then only `start(flowId)` starts a flow. */
export const chooseFlows: ChooseFlows = () => [];
