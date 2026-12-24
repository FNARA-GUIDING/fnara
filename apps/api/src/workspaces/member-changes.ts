import type { Database, Queryable, TransactionOptions } from '../database.js';
import { ApiError } from '../http/api-error.js';

/**
 * Everything that changes who belongs to a workspace runs in here, one change at a time per workspace.
 * The lock leaves room for work that only points at the project, such as saving a guide.
 */
export function changeMembers<T>(db: Database, projectId: string, work: (tx: Queryable) => Promise<T>, options?: TransactionOptions): Promise<T> {
  return db.transaction(async (tx) => {
    const [project] = await tx.query('select id from projects where id = $1 for no key update', [projectId]);
    if (!project) throw new ApiError('not_found', 'This workspace was deleted.');
    return work(tx);
  }, options);
}

/** Like `changeMembers`, for what only owners may do. While this waited, the caller may have lost the role that the guard saw. */
export function changeMembersAsOwner<T>(
  db: Database,
  projectId: string,
  callerId: string,
  work: (tx: Queryable) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  return changeMembers(db, projectId, async (tx) => {
    const [owner] = await tx.query(`select from memberships where project_id = $1 and account_id = $2 and role = 'owner'`, [projectId, callerId]);
    if (!owner) throw new ApiError('forbidden');
    return work(tx);
  }, options);
}

/** Call it after the change: throwing undoes it. */
export async function requireAnOwner(tx: Queryable, projectId: string): Promise<void> {
  const [owner] = await tx.query(`select from memberships where project_id = $1 and role = 'owner' limit 1`, [projectId]);
  if (!owner) throw new ApiError('conflict', 'A workspace needs an owner. Make someone else an owner first.');
}
