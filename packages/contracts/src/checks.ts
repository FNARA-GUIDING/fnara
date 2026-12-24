import type { PageRule, PersonRule, Trigger } from './targeting.js';
import type { TraitValue } from './person.js';

/** `waiting`: may still pass for this person. `failed`: will not, unless the person or the guide changes. */
export type CheckResult = 'passed' | 'waiting' | 'failed';

export interface PageRuleCheck {
  rule: PageRule;
  passed: boolean;
}

export interface PersonRuleCheck {
  rule: PersonRule;
  passed: boolean;
  /** What the person has. `null` when it is missing. */
  value: TraitValue;
}

/** What the person did with one flow. */
export interface FlowHistory {
  /** The furthest state so far. */
  state: 'started' | 'completed' | 'dismissed';
  /** When it last came up. Unix epoch milliseconds, like every time here. A guide left open that goes on keeps its time. */
  shownAt: number;
  /** When it was last finished or closed. */
  endedAt?: number;
}

/** One condition of a flow, with what decided it. */
export type TargetingCheck = { result: CheckResult } & (
  | { type: 'end' | 'start'; at: string }
  | { type: 'person'; rules: PersonRuleCheck[] }
  | { type: 'repeat'; history?: FlowHistory }
  | { type: 'page'; rules: PageRuleCheck[] }
  /** `shown`: other guides the person saw in the last 24 hours. */
  | { type: 'max_per_day'; shown: number }
  /** `lastAt`: when the person last saw another guide. */
  | { type: 'hours_between'; lastAt?: number }
  | { type: 'trigger'; trigger: Trigger }
);
