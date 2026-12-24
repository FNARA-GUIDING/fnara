import type { GuideStage, GuideSummary } from '@fnara/contracts';

/** What the badge says. A published guide with a start date to come is scheduled. */
export function statusOf({ stage, startsAt }: Pick<GuideSummary, 'stage' | 'startsAt'>): GuideStage | 'scheduled' {
  return stage === 'published' && startsAt && Date.parse(startsAt) > Date.now() ? 'scheduled' : stage;
}
