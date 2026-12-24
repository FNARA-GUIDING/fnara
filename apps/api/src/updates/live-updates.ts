import type { ProductUpdate } from '@fnara/contracts';
import type { Queryable } from '../database.js';

/** The live version of an update, also one with a date in the future. */
export interface LiveUpdate extends Pick<ProductUpdate, 'id' | 'title' | 'labels' | 'publishAt' | 'blocks'> {
  name: string;
  summary: string;
  /** `key`: its path in the `assets` bucket. */
  cover: { key: string; alt: string } | null;
  /** Language code to texts. The keys are those of `Translation` in the contracts. */
  translations: Record<string, Record<string, string>>;
}

/** The newest ones first, with the labels as they are now. `always`: these too, however old. */
export function loadLiveUpdates(db: Queryable, projectId: string, limit: number, always: string[] = []): Promise<LiveUpdate[]> {
  return db.query<LiveUpdate>(
    `select u.id, u.name, v.translations, v.body ->> 'title' as title, v.body ->> 'summary' as summary, v.body -> 'blocks' as blocks, v.body ->> 'publishAt' as "publishAt",
       (select jsonb_build_object('key', a.storage_key, 'alt', v.body -> 'cover' ->> 'alt') from assets a
        where a.project_id = $1 and a.id = (v.body -> 'cover' ->> 'assetId')::uuid and a.checked_at is not null) as cover,
       (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'text', l.text, 'color', l.color) order by l.position, l.id), '[]') from update_labels l
        where l.project_id = $1 and v.body -> 'labelIds' ? l.id::text) as labels
     from (
       select i.id, i.name, i.live_version_id, row_number() over (order by (v.body ->> 'publishAt')::timestamptz desc, i.id) as place
       from content_items i join content_versions v on v.id = i.live_version_id
       where i.project_id = $1 and i.kind = 'update' and i.stage = 'published'
     ) u join content_versions v on v.id = u.live_version_id
     where u.place <= $2 or u.id = any($3::uuid[]) order by u.place`,
    [projectId, limit, always],
  );
}

/** As people get it. */
export function toProductUpdate({ id, title, summary, blocks, labels, publishAt, cover }: LiveUpdate, pictureUrl: (key: string) => string): ProductUpdate {
  return {
    id,
    title,
    ...(summary.trim() && { summary }),
    ...(cover && { cover: { url: pictureUrl(cover.key), alt: cover.alt } }),
    labels,
    publishAt,
    blocks,
  };
}
