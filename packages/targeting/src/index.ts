/** Decides who sees which guide, and when. Pure: the SDK and the API give the same answer for the same input. */
export { decideFlows } from './decide.js';
export type { Cause, Check, Decision, FlowHistory, Result, Situation } from './decide.js';
export type { PageRuleCheck } from './page-rules.js';
export type { PersonRuleCheck } from './person-rules.js';
