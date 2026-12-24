/** SQL for a `content_items i` with its row `p` of `product_updates`. */

export const isoDate = (value: string) => `to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export const LABEL_IDS = `(
  select coalesce(jsonb_agg(l.id order by l.position, l.id), '[]') from product_update_labels u join update_labels l on l.id = u.label_id
  where u.project_id = i.project_id and u.update_id = i.id)`;

/** An `UpdateDraft`: the part of the draft that is JSON, together with the part that is in columns. */
export const updateBody = (publishAt: string) => `i.draft || jsonb_build_object(
  'cover', case when p.cover_asset_id is not null then jsonb_build_object('assetId', p.cover_asset_id, 'alt', p.cover_alt) end,
  'labelIds', ${LABEL_IDS}, 'publishAt', ${isoDate(publishAt)})`;
