import type { Queryable } from '../database.js';
import type { StoredEvent } from '../events/save-events.js';

const DAY = `(e.occurred_at at time zone 'utc')::date`;
const SPAN = `daterange(${DAY}, ${DAY} + 1)`;
const daysWith = (type: string) => `coalesce(range_agg(${SPAN}) filter (where e.type = '${type}'), '{}')`;

/** The rows of `person_days` that these events stand for. `source` is SQL that starts with `events e`. */
export const personDays = (source: string) => `
  select e.project_id, e.end_user_id, range_agg(${SPAN}) as active, ${daysWith('guide_shown')} as reached, ${daysWith('guide_completed')} as completed
  from ${source} group by 1, 2`;

/** The same for `guide_person_days`. Someone who closed a guide at two steps closed it once, so the step is left out. */
export const guidePersonDays = (source: string) => `
  select e.project_id, e.flow_id, e.type, case when e.type = 'guide_dismissed' then '' else coalesce(e.part_id, '') end as part_id,
    coalesce(e.item_id, '') as item_id, e.end_user_id, range_agg(${SPAN}) as days
  from ${source} and e.flow_id is not null and e.type not in ('survey_answered', 'article_viewed', 'custom') group by 1, 2, 3, 4, 5, 6`;

/** Adds events to the summaries. Doing it twice changes nothing. Call it with the row in `summaries` locked. */
export async function addToSummaries(tx: Queryable, source: string, values: unknown[]): Promise<void> {
  await tx.query(
    `insert into person_days as d (project_id, end_user_id, active, reached, completed) ${personDays(source)} order by 1, 2
     on conflict (project_id, end_user_id) do update
       set active = d.active + excluded.active, reached = d.reached + excluded.reached, completed = d.completed + excluded.completed
       where not (d.active @> excluded.active and d.reached @> excluded.reached and d.completed @> excluded.completed)`,
    values,
  );
  await tx.query(
    `insert into guide_person_days as d (project_id, flow_id, type, part_id, item_id, end_user_id, days) ${guidePersonDays(source)} order by 1, 2, 3, 4, 5, 6
     on conflict (project_id, flow_id, type, part_id, item_id, end_user_id) do update set days = d.days + excluded.days where not d.days @> excluded.days`,
    values,
  );
}

/** For new events, in their transaction. Those from a time that was already summed go into the summaries here. The others wait for the job. */
export async function addLateEvents(tx: Queryable, stored: StoredEvent[]): Promise<void> {
  if (!stored.length) return;
  const events = JSON.stringify(stored.map(({ projectId, event }) => ({ project_id: projectId, id: event.id, at: new Date(event.at) })));
  const rows = 'json_to_recordset($1) as r (project_id uuid, id uuid, at timestamptz)';
  const late = await tx.query<{ is_late: boolean }>(
    `select s.summed_until > (select min(r.at) from ${rows} where r.project_id = s.project_id) as is_late
     from summaries s where s.project_id in (select r.project_id from ${rows}) order by s.project_id for share`,
    [events],
  );
  if (!late.some((project) => project.is_late)) return;
  await addToSummaries(
    tx,
    `events e join ${rows} on e.project_id = r.project_id and e.client_event_id = r.id and e.occurred_at = r.at
     join summaries s on s.project_id = e.project_id where e.occurred_at < s.summed_until`,
    [events],
  );
}

/** Before the events of one person move to another. The job waits until they have moved. */
export async function holdSummaries(tx: Queryable, projectId: string): Promise<void> {
  await tx.query('select from summaries where project_id = $1 for share', [projectId]);
}

/** Everything one person did now belongs to another. */
export async function moveSummaries(tx: Queryable, from: string, to: string): Promise<void> {
  await tx.query(
    `with old as (delete from person_days d using end_users p where p.id = $1 and d.project_id = p.project_id and d.end_user_id = p.id returning d.*)
     insert into person_days as d (project_id, end_user_id, active, reached, completed)
     select project_id, $2::uuid, active, reached, completed from old
     on conflict (project_id, end_user_id) do update
       set active = d.active + excluded.active, reached = d.reached + excluded.reached, completed = d.completed + excluded.completed`,
    [from, to],
  );
  await tx.query(
    `with old as (delete from guide_person_days d using end_users p where p.id = $1 and d.project_id = p.project_id and d.end_user_id = p.id returning d.*)
     insert into guide_person_days as d (project_id, flow_id, type, part_id, item_id, end_user_id, days)
     select project_id, flow_id, type, part_id, item_id, $2::uuid, days from old order by 1, 2, 3, 4, 5
     on conflict (project_id, flow_id, type, part_id, item_id, end_user_id) do update set days = d.days + excluded.days`,
    [from, to],
  );
}
