import { Injectable } from '@nestjs/common';
import type { FlowType, ItemProblems, PublishResult } from '@fnara/contracts';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { Storage } from '../storage.js';
import { loadLiveContent } from './live-content.js';
import { contentProblems, draftProblems, type LinkTarget } from './publish-checks.js';
import { lockProject, requestRelease } from './release-requests.js';

/** Undoes the transaction, and is the answer. */
class NotPublished extends Error {
  constructor(readonly items: ItemProblems[]) {
    super('Not published');
  }
}

/** Turns drafts into live versions. Guides only: articles and updates come with their own API. */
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
        const together = contentProblems(await loadLiveContent(tx, projectId), ids);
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
  const picked = await tx.query<{ id: string; name: string; type: FlowType; draft: unknown; archived: boolean }>(
    `select i.id, i.name, f.type, i.draft, i.stage = 'archived' as archived
     from content_items i join flows f on f.project_id = i.project_id and f.id = i.id
     where i.project_id = $1 and i.id = any($2::uuid[]) order by i.id for update of i`,
    [projectId, ids],
  );
  if (picked.length < ids.length) throw new ApiError('not_found', 'One of these guides does not exist. It may have been deleted.');

  const guides = await tx.query<LinkTarget & { id: string }>(
    `select id, name, case when id = any($2::uuid[]) then 'published' else stage end as stage from content_items where project_id = $1 and kind = 'guide'`,
    [projectId, ids],
  );
  const targets = new Map(guides.map((guide) => [guide.id, guide]));
  return picked
    .map(({ id, name, type, draft, archived }) => ({
      itemId: id,
      name,
      problems: [
        ...(archived ? [{ path: '', message: 'This guide is archived. Take it out of the archive first.' }] : []),
        ...draftProblems(type, draft, targets),
      ],
    }))
    .filter(({ problems }) => problems.length > 0);
}

/** A guide whose live version is the same as the draft keeps that version. */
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
         i.draft, coalesce(t.translations, '{}'), i.draft_revision, $3
       from content_items i left join texts t on t.item_id = i.id left join content_versions live on live.id = i.live_version_id
       where i.project_id = $1 and i.id = any($2::uuid[])
         and (live.draft_revision, live.translations) is distinct from (i.draft_revision, coalesce(t.translations, '{}'))
       returning id, item_id
     )
     update content_items i set stage = 'published', live_version_id = coalesce((select id from added where item_id = i.id), i.live_version_id)
     where i.project_id = $1 and i.id = any($2::uuid[])`,
    [projectId, ids, accountId],
  );
}
