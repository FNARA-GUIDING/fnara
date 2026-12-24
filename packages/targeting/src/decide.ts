import type { Flow, FrequencyLimits, Release, Targeting, Traits, Trigger } from '@fnara/contracts';
import { checkPageRules, pageMatches, type PageRuleCheck } from './page-rules.js';
import { checkPersonRules, personMatches, type PersonRuleCheck } from './person-rules.js';

const HOUR_MS = 3_600_000;

/** What just happened. */
export type Cause =
  | { type: 'page_load' }
  /** The page is the same, the person or the traits are not. */
  | { type: 'identify' }
  | { type: 'event'; name: string }
  /** The element of the flows asked about was clicked, or appeared. Pass only those flows to `decideFlows`. */
  | { type: 'click' }
  | { type: 'element' };

/** What the person did with one flow. */
export interface FlowHistory {
  /** The furthest state so far. */
  state: 'started' | 'completed' | 'dismissed';
  /** When it last came up. Unix epoch milliseconds, like every time here. A guide left open that goes on keeps its time. */
  shownAt: number;
  /** When it was last finished or closed. */
  endedAt?: number;
}

export interface Situation {
  cause: Cause;
  /** Full address of the page. */
  url: string;
  traits: Traits;
  now: number;
  /** When the person came to this page. */
  pageAt: number;
  /** When this visit began. */
  visitAt: number;
  /** By flow id. No entry: never shown. */
  history: Record<string, FlowHistory>;
}

/** `waiting`: may still pass for this person. `failed`: will not, unless the person or the guide changes. */
export type Result = 'passed' | 'waiting' | 'failed';

/** One condition, with what decided it. */
export type Check = { result: Result } & (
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

export interface Decision {
  flow: Flow;
  /** Every condition of the flow. One that the flow does not set is left out. */
  checks: Check[];
  /** Why it does not show: the first failed check, else the first waiting one. Left out when it shows. */
  reason?: Check;
}

/** Decides about every flow, or only about `flows`. Highest priority first, which is also the order to show them in. */
export function decideFlows(release: Release, situation: Situation, flows: Flow[] = release.flows): Decision[] {
  const unlimited = new Set(release.flows.filter((flow) => !isLimited(flow)).map((flow) => flow.id));
  /** When each guide that counts for the limits was last shown. */
  const shown = new Map(Object.entries(situation.history).flatMap(([id, { shownAt }]) => (unlimited.has(id) ? [] : [[id, shownAt] as const])));
  return [...flows]
    .sort((a, b) => b.targeting.priority - a.targeting.priority)
    .map((flow) => {
      const checks = checkFlow(flow, situation, release.frequency, shown);
      const reason = checks.find((c) => c.result === 'failed') ?? checks.find((c) => c.result === 'waiting');
      if (reason) return { flow, checks, reason };
      // The limits of the flows after this one count it.
      if (isLimited(flow) && !goesOn(situation.history[flow.id])) shown.set(flow.id, situation.now);
      return { flow, checks };
    });
}

/** The order matters: the first check that does not pass is the reason. */
function checkFlow(flow: Flow, situation: Situation, limits: FrequencyLimits, shown: Map<string, number>): Check[] {
  const { targeting } = flow;
  const { now } = situation;
  const history = situation.history[flow.id];
  const checks: Check[] = [];

  if (targeting.endsAt) {
    checks.push({ type: 'end', at: targeting.endsAt, result: now < Date.parse(targeting.endsAt) ? 'passed' : 'failed' });
  }
  const people = checkPersonRules(targeting.people, situation.traits);
  checks.push({ type: 'person', rules: people, result: personMatches(targeting.people, people) ? 'passed' : 'failed' });
  checks.push(checkRepeat(targeting, situation, history));
  if (targeting.startsAt) {
    checks.push({ type: 'start', at: targeting.startsAt, result: now >= Date.parse(targeting.startsAt) ? 'passed' : 'waiting' });
  }
  const pages = checkPageRules(targeting.pages, situation.url);
  checks.push({ type: 'page', rules: pages, result: pageMatches(pages) ? 'passed' : 'waiting' });
  if (isLimited(flow)) {
    const others = [...shown].flatMap(([id, at]) => (id === flow.id ? [] : [at]));
    checks.push(...checkLimits(limits, others, now, goesOn(history)));
  }
  checks.push({ type: 'trigger', trigger: targeting.trigger, result: isTriggered(targeting.trigger, situation.cause) ? 'passed' : 'waiting' });
  return checks;
}

function checkRepeat({ repeat }: Targeting, { cause, pageAt, visitAt }: Situation, history?: FlowHistory): Check {
  let result: Result = 'passed';
  if (history) {
    const { state, endedAt = 0 } = history;
    if (repeat !== 'always' && state === 'completed') result = 'failed';
    else if (repeat === 'once' && state === 'dismissed') result = 'failed';
    else if (repeat === 'until' && state === 'dismissed' && endedAt >= visitAt) result = 'waiting';
    // Knowing the person better is not a new page: what they closed here stays closed.
    else if (cause.type === 'identify' && endedAt >= pageAt) result = 'waiting';
  }
  return { type: 'repeat', result, ...(history && { history }) };
}

function isTriggered(trigger: Trigger, cause: Cause): boolean {
  if (trigger.type === 'event') return cause.type === 'event' && cause.name === trigger.name;
  // `manual` never equals a cause: it starts without asking here.
  return trigger.type === cause.type || (trigger.type === 'page_load' && cause.type === 'identify');
}

/** The limits are for guides that come up by themselves. The resource center is a button that is always there. */
const isLimited = (flow: Flow) => flow.targeting.trigger.type !== 'manual' && flow.type !== 'resource_center';

/** A guide that was left open, such as a tour over a page load. It is not one more guide. */
const goesOn = (history?: FlowHistory) => history?.state === 'started';

function checkLimits({ maxPerDay, hoursBetween }: FrequencyLimits, others: number[], now: number, exempt: boolean): Check[] {
  // Either side of now: a clock that was once wrong must not block guides for years.
  const within = (hours: number) => others.filter((at) => Math.abs(now - at) < hours * HOUR_MS);
  const result = (ok: boolean): Result => (ok || exempt ? 'passed' : 'waiting');

  const checks: Check[] = [];
  if (maxPerDay !== undefined) {
    const count = within(24).length;
    checks.push({ type: 'max_per_day', shown: count, result: result(count < maxPerDay) });
  }
  if (hoursBetween !== undefined) {
    checks.push({
      type: 'hours_between',
      result: result(!within(hoursBetween).length),
      ...(others.length && { lastAt: Math.max(...others) }),
    });
  }
  return checks;
}
