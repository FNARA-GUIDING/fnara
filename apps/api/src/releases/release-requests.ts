import type { ReleaseInfo } from '@fnara/contracts';
import type { Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';

const INFO = `
  r.number, r.state, r.id is not distinct from p.live_release_id as "isLive", r.created_at as "requestedAt",
  coalesce(nullif(a.name, ''), a.email) as "requestedBy", r.finished_at as "finishedAt", r.error`;

/**
 * Until the transaction ends, nobody else publishes in this project, changes what is live, or moves the pointer.
 * Always the first lock of a transaction, so that two of them cannot wait for each other.
 */
export async function lockProject(tx: Queryable, projectId: string): Promise<void> {
  const projects = await tx.query('select id from projects where id = $1 for no key update', [projectId]);
  if (projects.length === 0) throw new ApiError('not_found', 'This workspace was deleted.');
}

/**
 * For what visitors send: first in the transaction, before it touches a row of the project. Only deleting the project locks
 * out `key share`. That can take minutes: visitors who wait for it would use up the connections of every other project.
 */
export async function keepProject(tx: Queryable, projectId: string): Promise<void> {
  const projects = await tx.query('select id from projects where id = $1 for key share skip locked', [projectId]);
  if (projects.length === 0) throw new ApiError('not_found', 'This workspace was deleted.');
}

/**
 * Asks for a release with everything that is live when it is built, a moment later (`ReleaseWorker`). Call it in the
 * transaction that changed what people see, after `lockProject`. It takes the place of a request that still waits.
 */
export async function requestRelease(tx: Queryable, projectId: string, accountId: string): Promise<ReleaseInfo> {
  await tx.query(`update releases set state = 'skipped', finished_at = now() where project_id = $1 and state = 'queued'`, [projectId]);
  const [release] = await tx.query<{ number: number }>(
    `insert into releases (project_id, number, requested_by)
     select $1, coalesce(max(number), 0) + 1, $2 from releases where project_id = $1 returning number`,
    [projectId, accountId],
  );
  return (await findReleases(tx, projectId, release!.number))[0]!;
}

/** Newest first. Without a number: the latest ones, and the live one however old it is. */
export function findReleases(db: Queryable, projectId: string, number?: number): Promise<ReleaseInfo[]> {
  return db.query<ReleaseInfo>(
    `select ${INFO} from releases r join projects p on p.id = r.project_id left join accounts a on a.id = r.requested_by
     where r.project_id = $1 and case when $2::int is not null then r.number = $2 else r.state <> 'skipped' and (
       r.id = p.live_release_id
       or r.number in (select number from releases where project_id = $1 and state <> 'skipped' order by number desc limit 20)) end
     order by r.number desc`,
    [projectId, number],
  );
}
