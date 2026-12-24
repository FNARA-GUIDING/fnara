import { Injectable } from '@nestjs/common';
import type { Compared, FlowType, GuideDraft, GuideResults, Overview, PeoplePerDay, ResultsDays } from '@fnara/contracts';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { needsLook } from './attention.js';
import { contentOf, partsOf } from './parts.js';
import { inPeriod, type Period } from './period.js';
import { guidePersonDays, personDays } from './summaries.js';
import { questionResults } from './survey-results.js';

type Counts = Record<'active' | 'reached' | 'completed', number>;
type OverviewCounts = Counts & Record<`${keyof Counts}Before`, number>;

interface PartCount extends Compared {
  type: string;
  partId: string;
  itemId: string;
}

/**
 * The summaries hold each person once, so counting them is counting rows. The people of the live part, since the last
 * run of the job, are added when the summaries do not have them in that period yet.
 */
@Injectable()
export class ResultsService {
  constructor(private readonly db: Database) {}

  overview(projectId: string, days: ResultsDays): Promise<Overview> {
    return inPeriod(this.db, projectId, days, async (tx, period) => {
      const { active, activeBefore, reached, reachedBefore, completed, completedBefore } = await countPeople(tx, period);
      return {
        days,
        active: { now: active, before: activeBefore },
        reached: { now: reached, before: reachedBefore },
        completed: { now: completed, before: completedBefore },
        perDay: await countPerDay(tx, period),
        needsLook: await needsLook(tx, period),
      };
    });
  }

  guide(projectId: string, id: string, days: ResultsDays): Promise<GuideResults> {
    return inPeriod(this.db, projectId, days, async (tx, period) => {
      const [guide] = await tx.query<{ type: FlowType; draft: GuideDraft }>(
        `select f.type, coalesce(v.body, i.draft) as draft from content_items i join flows f on f.project_id = i.project_id and f.id = i.id
         left join content_versions v on v.id = i.live_version_id where i.project_id = $1 and i.id = $2`,
        [projectId, id],
      );
      if (!guide) throw new ApiError('not_found', 'This guide does not exist. It may have been deleted.');
      const counts = await countParts(tx, period, id);
      const total = (type: string): Compared => {
        const { now = 0, before = 0 } = counts.find((count) => count.type === type) ?? {};
        return { now, before };
      };
      const totals = { days, seen: total('guide_shown'), completed: total('guide_completed'), closed: total('guide_dismissed') };
      return { ...totals, ...(await details(tx, period, id, guide, counts)) };
    });
  }
}

async function details(tx: Queryable, period: Period, id: string, { type, draft }: { type: FlowType; draft: GuideDraft }, counts: PartCount[]) {
  const people = (event: string, partId: string) => counts.find((count) => count.type === event && count.partId === partId)?.now ?? 0;
  const parts = partsOf(type, draft);
  switch (type) {
    case 'announcement':
      return { type };
    case 'tour':
      return { type, steps: parts.map((part) => ({ ...part, people: people('step_viewed', part.id), lost: people('guide_lost', part.id) })) };
    case 'hotspot':
      return { type, hotspots: parts.map((part) => ({ ...part, people: people('hotspot_opened', part.id), lost: people('guide_lost', part.id) })) };
    case 'checklist':
      return { type, items: parts.map((part) => ({ ...part, people: people('checklist_item_completed', part.id) })) };
    case 'survey':
      return { type, questions: await questionResults(tx, period, id, contentOf<'survey'>(draft).questions) };
    case 'resource_center':
      return { type, items: await clickedItems(tx, period.projectId, draft, counts) };
  }
}

async function clickedItems(tx: Queryable, projectId: string, draft: GuideDraft, counts: PartCount[]) {
  const clicks = counts.filter(({ type, now }) => type === 'resource_clicked' && now > 0);
  const { sections } = contentOf<'resource_center'>(draft);
  // The guide holds the names of everything but updates.
  const updateSections = sections.filter(({ type }) => type === 'updates').map(({ id }) => id);
  const updateIds = clicks.filter(({ partId }) => updateSections.includes(partId)).map(({ itemId }) => itemId);
  const updates = updateIds.length
    ? await tx.query<{ id: string; name: string }>(`select id, name from content_items where project_id = $1 and kind = 'update' and id::text = any($2)`, [projectId, updateIds])
    : [];
  const items = sections.flatMap((section) => {
    const own = section.type === 'flows' || section.type === 'links' ? section.items.map(({ id, title }) => ({ id, name: title })) : section.type === 'updates' ? updates : [];
    return [...own, { id: '', name: section.title }].map((item) => ({ ...item, sectionId: section.id }));
  });
  return items
    .map(({ id, name, sectionId }) => ({
      id: id || sectionId,
      name,
      sectionId,
      people: clicks.find(({ partId, itemId }) => partId === sectionId && itemId === id)?.now ?? 0,
    }))
    .filter(({ people }) => people > 0)
    .sort((a, b) => b.people - a.people);
}

const LIVE = 'e.project_id = $1 and e.occurred_at >= $4 and e.occurred_at < $5';
/** People of the live part `l` who are in a period, and are not counted from the summaries `d`. */
const isNew = (days: string, period: '$2' | '$3') => `l.${days} && ${period}::daterange and not coalesce(d.${days} && ${period}::daterange, false)`;
const values = ({ projectId, now, before, liveFrom, until }: Period) => [projectId, now, before, liveFrom, until];

async function countPeople(tx: Queryable, period: Period): Promise<OverviewCounts> {
  const columns = (condition: (days: string, period: '$2' | '$3') => string) =>
    ['active', 'reached', 'completed']
      .map((days) => `count(*) filter (where ${condition(days, '$2')})::int as "${days}", count(*) filter (where ${condition(days, '$3')})::int as "${days}Before"`)
      .join(', ');
  const [summed] = await tx.query<OverviewCounts>(
    `select ${columns((days, range) => `${days} && ${range}::daterange`)} from person_days where project_id = $1`,
    values(period).slice(0, 3),
  );
  const [live] = await tx.query<OverviewCounts>(
    `select ${columns(isNew)} from (${personDays(`events e where ${LIVE}`)}) l left join person_days d using (project_id, end_user_id)`,
    values(period),
  );
  return Object.fromEntries(Object.entries(summed!).map(([name, people]) => [name, people + live![name as keyof OverviewCounts]])) as OverviewCounts;
}

function countPerDay(tx: Queryable, { projectId, now, liveFrom, until }: Period): Promise<PeoplePerDay[]> {
  return tx.query<PeoplePerDay>(
    `with live as (
       select x.day, sum(x.was_reached) as reached, sum(x.was_completed) as completed
       from (${personDays('events e where e.project_id = $1 and e.occurred_at >= $3 and e.occurred_at < $4')}) l
       left join person_days d using (project_id, end_user_id),
       lateral days_of(l.reached - coalesce(d.reached, '{}'), l.completed - coalesce(d.completed, '{}')) x group by 1
     )
     select days.day::text, (coalesce(t.reached, 0) + coalesce(live.reached, 0))::int as reached, (coalesce(t.completed, 0) + coalesce(live.completed, 0))::int as completed
     from (select lower($2::daterange) + i as day from generate_series(0, upper($2::daterange) - lower($2::daterange) - 1) i) days
     left join daily_people t on t.project_id = $1 and t.day = days.day left join live on live.day = days.day order by days.day`,
    [projectId, now, liveFrom, until],
  );
}

/** People for everything that happened in one guide, in both periods. */
async function countParts(tx: Queryable, period: Period, flowId: string): Promise<PartCount[]> {
  const summed = await tx.query<PartCount>(
    `select type, part_id as "partId", item_id as "itemId", count(*) filter (where days && $2::daterange)::int as now, count(*) filter (where days && $3::daterange)::int as before
     from guide_person_days where project_id = $1 and flow_id = $4 group by 1, 2, 3`,
    [...values(period).slice(0, 3), flowId],
  );
  const live = await tx.query<PartCount>(
    `select l.type, l.part_id as "partId", l.item_id as "itemId", count(*) filter (where ${isNew('days', '$2')})::int as now, count(*) filter (where ${isNew('days', '$3')})::int as before
     from (${guidePersonDays(`events e where ${LIVE} and e.flow_id = $6`)}) l
     left join guide_person_days d using (project_id, flow_id, type, part_id, item_id, end_user_id) group by 1, 2, 3`,
    [...values(period), flowId],
  );
  const counts = new Map<string, PartCount>();
  for (const count of [...summed, ...live]) {
    const key = [count.type, count.partId, count.itemId].join(' ');
    const { now = 0, before = 0 } = counts.get(key) ?? {};
    counts.set(key, { ...count, now: now + count.now, before: before + count.before });
  }
  return [...counts.values()];
}
