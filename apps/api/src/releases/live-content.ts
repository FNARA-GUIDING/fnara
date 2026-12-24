import type { Theme } from '@fnara/contracts';
import type { LiveArticle, LiveCollection } from '../articles/article-files.js';
import type { Queryable } from '../database.js';
import { loadLiveUpdates } from '../updates/live-updates.js';
import type { LiveContent, LiveGuide } from './release-builder.js';

export async function loadSettings(db: Queryable, projectId: string): Promise<Omit<LiveContent, 'guides' | 'updates' | 'articles' | 'collections'>> {
  const [project] = await db.query<{ theme: Theme; maxPerDay: number | null; hoursBetween: number | null }>(
    'select theme, max_per_day as "maxPerDay", hours_between as "hoursBetween" from projects where id = $1',
    [projectId],
  );
  if (!project) throw new Error('The project was deleted');
  const languages = await db.query<LiveContent['languages'][number]>(
    'select code, direction, is_main as "isMain" from project_languages where project_id = $1 order by position, code',
    [projectId],
  );
  return { ...project, languages };
}

/** Every page loads the release. The public updates page has the older ones. */
const MAX_UPDATES = 100;

/** Only live versions: no draft is read here. `changed`: these updates are in it however old they are, so that they are checked. */
export async function loadLiveContent(tx: Queryable, projectId: string, changed: string[] = []): Promise<LiveContent> {
  const guides = await tx.query<LiveGuide>(
    `select i.id, i.name, f.type, v.number as version, v.body, v.translations
     from content_items i join flows f on f.project_id = i.project_id and f.id = i.id join content_versions v on v.id = i.live_version_id
     where i.project_id = $1 and i.stage = 'published' order by i.created_at, i.id`,
    [projectId],
  );
  const articles = await tx.query<LiveArticle>(
    `select i.id, i.name, v.id as "versionId", v.number as version, a.collection_id as "collectionId",
       v.body ->> 'title' as title, coalesce(v.body ->> 'summary', '') as summary,
       (select coalesce(jsonb_object_agg(t.key, (
          select coalesce(jsonb_object_agg(l.key, l.value), '{}') from jsonb_each(t.value) l
          where l.key in ('articles.items.' || i.id || '.title', 'articles.items.' || i.id || '.summary'))), '{}')
        from jsonb_each(v.translations) t where t.value <> '{}') as translations
     from content_items i join articles a on a.project_id = i.project_id and a.id = i.id join content_versions v on v.id = i.live_version_id
     where i.project_id = $1 and i.stage = 'published' order by a.position, i.created_at, i.id`,
    [projectId],
  );
  const collections = await tx.query<LiveCollection>('select id, title, parent_id as "parentId" from collections where project_id = $1 order by position, created_at, id', [projectId]);
  const updates = await loadLiveUpdates(tx, projectId, MAX_UPDATES, changed);
  return { ...(await loadSettings(tx, projectId)), guides, updates, articles, collections };
}
