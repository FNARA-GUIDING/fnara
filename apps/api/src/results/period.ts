import type { ResultsDays } from '@fnara/contracts';
import type { Database, Queryable } from '../database.js';

/** Dates and times as text for SQL. */
export interface Period {
  projectId: string;
  /** `daterange`s. */
  now: string;
  before: string;
  /** What happened from here on, up to `until`, is not in the summaries yet. */
  liveFrom: string;
  until: string;
}

/** Runs queries that all see the same moment, or an event could be counted twice or not at all while the job runs. */
export function inPeriod<T>(db: Database, projectId: string, days: ResultsDays, work: (tx: Queryable, period: Period) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query('set transaction isolation level repeatable read, read only');
    // Compiling takes longer than any of these queries.
    await tx.query('set local jit = off');
    const [period] = await tx.query<Period>(
      `select project_id as "projectId", daterange(ends - $2::int, ends)::text as now, daterange(ends - 2 * $2::int, ends - $2::int)::text as before,
         greatest(summed_until, (ends - 2 * $2::int)::timestamp at time zone 'utc')::text as "liveFrom", (ends::timestamp at time zone 'utc')::text as until
       from summaries, lateral (select (now() at time zone 'utc')::date + 1 as ends) d where project_id = $1`,
      [projectId, days],
    );
    // Between the check of the membership and this, the project was deleted.
    if (!period) throw new Error('The project has no row in "summaries"');
    return work(tx, period);
  });
}
