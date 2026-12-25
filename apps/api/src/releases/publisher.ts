import { Injectable } from '@nestjs/common';
import type { FlowType, ItemProblems, PublishResult } from '@fnara/contracts';
import { draftProblems, type LinkTarget } from '@fnara/contracts/schemas';
import { type LiveArticle, loadVersions } from '../articles/article-files.js';
import { type ContentKind, PUBLISHED_REVISION } from '../content/items.js';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { Storage } from '../storage.js';
import { updateBody } from '../updates/update-body.js';
import { loadLiveContent } from './live-content.js';
import { articleProblems, contentProblems } from './publish-checks.js';
import { lockProject, requestRelease } from './release-requests.js';

/** Undoes the transaction, and is the answer. */
class NotPublished extends Error {
  constructor(readonly items: ItemProblems[]) {
    super('Not published');
  }
}

/** Turns drafts into live versions: guides, articles and updates. */
@Injectable()
export class Publisher {
  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
  ) {}

  /** All of them or none. With `onlyCheck` nothing changes, and the problems are the same. */
  async publish(projectId: string, accountId: string, ids: string[], { onlyCheck = false } = {}): Promise<PublishResult> {
    if (!this.storage.available) throw new ApiError('unavailable', 'Publishing is not set up on this server.');
    try {
      return await this.db.transaction(async (tx) => {
        await lockProject(tx, projectId);
        const inDrafts = await checkDrafts(tx, projectId, ids);
        if (inDrafts.length > 0) throw new NotPublished(inDrafts);
        await goLive(tx, projectId, accountId, ids);
        const content = await loadLiveContent(tx, projectId, ids);
        const together = [...contentProblems(content, ids), ...(await checkArticles(tx, content.articles.filter(({ id }) => ids.includes(id))))];
        if (together.length > 0 || onlyCheck) throw new NotPublished(together);
        return { items: [], release: await requestRelease(tx, projectId, accountId) };
      });
    } catch (error) {
      if (error instanceof NotPublished) return { items: error.items, release: null };
      throw error;
    }
  }
}

async function checkDrafts(tx: Queryable, projectId: string, ids: string[]): Promise<ItemProblems[]> {
  const picked = await tx.query<{ id: string; name: string; kind: ContentKind; type: FlowType | null; draft: unknown; archived: boolean }>(
    `select i.id, i.name, i.kind, f.type, i.draft, i.stage = 'archived' as archived
     from content_items i left join flows f on f.project_id = i.project_id and f.id = i.id
     where i.project_id = $1 and i.id = any($2::uuid[]) order by i.id for update of i`,
    [projectId, ids],
  );
  if (picked.length < ids.length) throw new ApiError('not_found', 'One of these items does not exist. It may have been deleted.');

  const guides = await tx.query<LinkTarget & { id: string }>(
    `select id, name, case when id = any($2::uuid[]) then 'published' else stage end as stage from content_items where project_id = $1 and kind = 'guide'`,
    [projectId, ids],
  );
  const targets = new Map(guides.map((guide) => [guide.id, guide]));
  return picked
    .map(({ id, name, kind, type, draft, archived }) => ({
      itemId: id,
      name,
      problems: [
        ...(archived ? [{ path: '', message: `This ${kind} is archived. Take it out of the archive first.` }] : []),
        ...draftProblems(type ?? (kind as Exclude<ContentKind, 'guide'>), draft, targets),
      ],
    }))
    .filter(({ problems }) => problems.length > 0);
}

/** After `goLive`. Translations are part of a version, and were not checked as part of the draft. */
async function checkArticles(tx: Queryable, articles: LiveArticle[]): Promise<ItemProblems[]> {
  const versions = await loadVersions(tx, articles.map(({ versionId }) => versionId));
  return articles
    .map(({ id, name }) => ({ itemId: id, name, problems: versions.filter(({ itemId }) => itemId === id).flatMap(articleProblems) }))
    .filter(({ problems }) => problems.length > 0);
}

/** The body of a new version. An update without a date gets now, or keeps the date that people already see. */
const SEEN_DATE = `(live.body ->> 'publishAt')::timestamptz`;
const BODY = `case when p.id is null then i.draft else ${updateBody(`coalesce(p.publish_at, case when ${SEEN_DATE} <= now() then ${SEEN_DATE} end, now())`)} end`;

/** An item whose live version is the same as the draft keeps that version. */
async function goLive(tx: Queryable, projectId: string, accountId: string, ids: string[]): Promise<void> {
  await tx.query(
    `with texts as (
       select t.item_id, jsonb_object_agg(t.language, l.lines) as translations
       from content_translations t, lateral (
         select coalesce(jsonb_object_agg(key, value -> 'text'), '{}') as lines from jsonb_each(t.texts) where value ->> 'text' ~ '\\S'
       ) l
       where t.project_id = $1 and t.item_id = any($2::uuid[]) group by t.item_id
     ), added as (
       insert into content_versions (project_id, item_id, number, body, translations, draft_revision, published_by)
       select i.project_id, i.id, 1 + coalesce((select max(number) from content_versions where item_id = i.id), 0),
         ${BODY}, coalesce(t.translations, '{}'), i.draft_revision, $3
       from content_items i left join texts t on t.item_id = i.id left join content_versions live on live.id = i.live_version_id
         left join product_updates p on p.id = i.id
       where i.project_id = $1 and i.id = any($2::uuid[])
         and (live.id is null or (${PUBLISHED_REVISION('live')}, live.translations) is distinct from (i.draft_revision, coalesce(t.translations, '{}')))
       returning id, item_id
     )
     update content_items i set stage = 'published', live_version_id = coalesce((select id from added where item_id = i.id), i.live_version_id)
     where i.project_id = $1 and i.id = any($2::uuid[])`,
    [projectId, ids, accountId],
  );
}
