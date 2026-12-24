import type { Theme } from '@fnara/contracts';
import type { Queryable } from '../database.js';
import type { LiveContent, LiveGuide } from './release-builder.js';

export async function loadSettings(db: Queryable, projectId: string): Promise<Omit<LiveContent, 'guides'>> {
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

/** Only live versions: no draft is read here. */
export async function loadLiveContent(tx: Queryable, projectId: string): Promise<LiveContent> {
  const guides = await tx.query<LiveGuide>(
    `select i.id, i.name, f.type, v.number as version, v.body, v.translations
     from content_items i join flows f on f.project_id = i.project_id and f.id = i.id join content_versions v on v.id = i.live_version_id
     where i.project_id = $1 and i.stage = 'published' order by i.created_at, i.id`,
    [projectId],
  );
  return { ...(await loadSettings(tx, projectId)), guides };
}
