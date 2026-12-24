import type { Flow, Release } from '@fnara/contracts';
import { decideFlows, type Situation } from '@fnara/targeting';

/** Picks the flows that start by themselves now, highest priority first. Looks at every flow, or only at `flows`. */
export type ChooseFlows = (release: Release, situation: Situation, flows?: Flow[]) => Flow[];

export const chooseFlows: ChooseFlows = (release, situation, flows) =>
  decideFlows(release, situation, flows).flatMap(({ flow, reason }) => (reason ? [] : [flow]));
