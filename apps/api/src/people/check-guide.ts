import type { CheckResult, GuideStage, PersonCheckItem, Release } from '@fnara/contracts';
import { decideFlows, type Situation } from '@fnara/targeting';

/** The SDK begins a new visit after this long without activity (`VISIT_GAP_MS` there). */
const VISIT_GAP_MS = 30 * 60_000;

export interface GuideCheck {
  result: CheckResult;
  checks: PersonCheckItem[];
  /** Ids of guides that would show first and use up the limit that this one waits for. */
  first: string[];
}

/** Every condition of one guide in `release`, decided by the code that the SDK runs. Without an address, the page rules wait. */
export function checkGuide(release: Release, guideId: string, { url, ...rest }: Omit<Situation, 'url'> & { url?: string }): GuideCheck {
  const decisions = decideFlows(release, { ...rest, url: url ?? '' });
  const place = decisions.findIndex(({ flow }) => flow.id === guideId);
  const checks = decisions[place]!.checks.map((check) =>
    check.type === 'page' && url === undefined && check.rules.length > 0
      ? { ...check, result: 'waiting' as const, rules: check.rules.map(({ rule }) => ({ rule, passed: false })) }
      : check,
  );
  const waitsForLimit = checks.some(({ type, result }) => result === 'waiting' && (type === 'max_per_day' || type === 'hours_between'));
  const first = decisions
    .slice(0, place)
    // The resource center does not count for the limits, and a guide that was left open is not one more.
    .filter(({ flow, reason }) => !reason && flow.type !== 'resource_center' && rest.history[flow.id]?.state !== 'started')
    .map(({ flow }) => flow.id);
  return { result: overall(checks), checks, first: waitsForLimit ? first : [] };
}

export function overall(checks: { result: CheckResult }[]): CheckResult {
  const has = (result: CheckResult) => checks.some((check) => check.result === result);
  return has('failed') ? 'failed' : has('waiting') ? 'waiting' : 'passed';
}

/** When the visit began that `now` is part of. `times`: when the person was active, newest first. */
export function visitStart(times: number[], now: number): number {
  let start = now;
  for (const time of times) {
    if (start - time > VISIT_GAP_MS) break;
    start = Math.min(start, time);
  }
  return start;
}

/** A guide in the release is live, whatever happened to it since: that is what websites have. */
export function checkLive(inRelease: boolean, stage: GuideStage): PersonCheckItem {
  return { type: 'live', stage, result: inRelease ? 'passed' : stage === 'published' ? 'waiting' : 'failed' };
}
