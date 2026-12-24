/** Decides who sees which guide, and when. Pure: the SDK and the API give the same answer for the same input. */
export { decideFlows } from './decide.js';
export type { Cause, Decision, Situation } from './decide.js';
export type { CheckResult as Result, FlowHistory, PageRuleCheck, PersonRuleCheck, TargetingCheck as Check } from '@fnara/contracts';
