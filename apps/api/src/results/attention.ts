import type { FlowType, GuideDraft, NeedsLook } from '@fnara/contracts';
import { textAt } from '@fnara/contracts/schemas';
import type { Queryable } from '../database.js';
import { partsOf } from './parts.js';
import type { Period } from './period.js';

/** A line of `content_translations.texts`. */
interface Line {
  text?: unknown;
  source?: unknown;
}

interface PublishedGuide {
  id: string;
  name: string;
  type: FlowType;
  live: GuideDraft;
  /** Null without translations. */
  draft: GuideDraft | null;
  translations: { language: string; texts: Record<string, Line> }[];
  nobodySawIt: boolean;
}

/** Published guides that may not work as they should. */
export async function needsLook(tx: Queryable, { projectId, now, liveFrom, until }: Period): Promise<NeedsLook[]> {
  const guides = await tx.query<PublishedGuide>(
    `select i.id, i.name, f.type, v.body as live, case when t.list is not null then i.draft end as draft, coalesce(t.list, '[]') as translations,
       (select min(created_at) from content_versions where item_id = i.id) < now() - interval '7 days'
         and not exists (select from guide_person_days d where d.project_id = i.project_id and d.flow_id = i.id and d.type = 'guide_shown' and d.days && $2::daterange)
         and not exists (
           select from events e where e.project_id = i.project_id and e.flow_id = i.id and e.type = 'guide_shown'
             and e.occurred_at >= greatest($3::timestamptz, lower($2::daterange)::timestamp at time zone 'utc') and e.occurred_at < $4) as "nobodySawIt"
     from content_items i
     join flows f on f.project_id = i.project_id and f.id = i.id
     join content_versions v on v.id = i.live_version_id
     left join lateral (
       select json_agg(json_build_object('language', t.language, 'texts', t.texts) order by l.position, l.code) as list
       from content_translations t join project_languages l on l.project_id = t.project_id and l.code = t.language and not l.is_main
       where t.project_id = i.project_id and t.item_id = i.id
     ) t on true
     where i.project_id = $1 and i.stage = 'published' order by i.name, i.id`,
    [projectId, now, liveFrom, until],
  );
  // Since the exact time of the live version, which may have repaired it. The summaries only know days, so the day of publishing comes from `events`.
  const lost = await tx.query<{ guideId: string; partId: string; people: number }>(
    `select g.id as "guideId", p.part_id as "partId", count(*)::int as people
     from (
       select i.project_id, i.id, greatest(v.created_at, lower($2::daterange)::timestamp at time zone 'utc') as since, d.next_day,
         daterange(least(greatest(lower($2::daterange), d.next_day), upper($2::daterange)), upper($2::daterange)) as days
       from content_items i join content_versions v on v.id = i.live_version_id, lateral (select (v.created_at at time zone 'utc')::date + 1 as next_day) d
       where i.project_id = $1 and i.stage = 'published'
     ) g, lateral (
       select d.part_id, d.end_user_id from guide_person_days d
       where d.project_id = g.project_id and d.flow_id = g.id and d.type = 'guide_lost' and d.days && g.days
       union
       select e.part_id, e.end_user_id from events e
       where e.project_id = g.project_id and e.flow_id = g.id and e.type = 'guide_lost' and e.occurred_at >= greatest($3::timestamptz, g.since) and e.occurred_at < $4
       union
       select e.part_id, e.end_user_id from events e
       where e.project_id = g.project_id and e.flow_id = g.id and e.type = 'guide_lost' and e.occurred_at >= g.since
         and e.occurred_at < least(g.next_day::timestamp at time zone 'utc', $4)
     ) p group by 1, 2 order by 3 desc, 1, 2`,
    [projectId, now, liveFrom, until],
  );

  const about = ({ id, name }: PublishedGuide) => ({ guideId: id, guideName: name });
  const byId = new Map(guides.map((guide) => [guide.id, guide]));
  return [
    ...lost.flatMap(({ guideId, partId, people }): NeedsLook[] => {
      const guide = byId.get(guideId)!;
      // A step that is gone needs nothing.
      const part = partsOf(guide.type, guide.live).find(({ id }) => id === partId);
      return part ? [{ ...about(guide), type: 'missing_element', part, people }] : [];
    }),
    ...guides.filter(({ nobodySawIt }) => nobodySawIt).map((guide): NeedsLook => ({ ...about(guide), type: 'no_views' })),
    ...guides.flatMap((guide): NeedsLook[] => {
      const languages = guide.translations.filter(({ texts }) => isOutdated(guide.id, guide.draft!, texts)).map(({ language }) => language);
      return languages.length ? [{ ...about(guide), type: 'outdated_translation', languages }] : [];
    }),
  ];
}

/** Whether a text was changed after it was translated. A text that is gone, or was not translated yet, does not count. */
export function isOutdated(guideId: string, draft: GuideDraft, texts: Record<string, Line>): boolean {
  const root = { flows: [{ id: guideId, ...draft }] };
  return Object.entries(texts).some(([key, { text, source }]) => {
    const current = textAt(root, key);
    return typeof text === 'string' && /\S/.test(text) && current !== undefined && current !== source;
  });
}
