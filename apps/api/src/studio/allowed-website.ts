import type { Queryable } from '../database.js';
import { covers } from '../websites/origins.js';

/** Asks the database, not `KnownKeys`: a website that was removed stops at once. */
export async function isAllowed(db: Queryable, projectId: string, origin: string): Promise<boolean> {
  const allowed = await db.query<{ origin: string }>('select origin from allowed_origins where project_id = $1', [projectId]);
  return allowed.some((website) => covers(website.origin, origin));
}
