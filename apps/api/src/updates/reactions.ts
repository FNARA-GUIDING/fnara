import type { UpdateReaction } from '@fnara/contracts';
import type { Queryable } from '../database.js';

/** Someone on the customer's site, or a browser on the public page. */
type Reader = { end_user_id: string } | { visitor_id: string };

/** After `keepProject`. The last one counts, and null takes it back. False when people cannot see such an update (yet). */
export async function saveReaction(tx: Queryable, projectId: string, updateId: string, reader: Reader, reaction: UpdateReaction | null): Promise<boolean> {
  const [[column, value]] = Object.entries(reader) as [['end_user_id' | 'visitor_id', string]];
  const visible = `
    from product_updates u join content_items i on i.project_id = u.project_id and i.id = u.id join content_versions v on v.id = i.live_version_id
    where u.project_id = $1 and u.id = $2 and i.stage = 'published' and (v.body ->> 'publishAt')::timestamptz <= now()`;
  if (reaction === null) {
    await tx.query(`delete from update_reactions where project_id = $1 and update_id = $2 and ${column} = $3`, [projectId, updateId, value]);
    return (await tx.query(`select u.id ${visible}`, [projectId, updateId])).length > 0;
  }
  const saved = await tx.query(
    `insert into update_reactions (project_id, update_id, ${column}, reaction) select $1, u.id, $3, $4 ${visible} for key share of u
     on conflict (update_id, ${column}) do update set reaction = excluded.reaction returning id`,
    [projectId, updateId, value, reaction],
  );
  return saved.length > 0;
}
