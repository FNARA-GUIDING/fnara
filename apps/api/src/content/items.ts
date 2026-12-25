import { isDeepStrictEqual } from 'node:util';
import type { GuideStage, GuideVersion, TranslatedLine } from '@fnara/contracts';
import type { Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { discardTranslations, saveLines, TRANSLATIONS_WAIT } from './translations.js';

/** What guides, articles and updates share: stages, saving a draft, and the history. The kind is also what people call it. */
export type ContentKind = 'guide' | 'article' | 'update';
export type StageAction = 'pause' | 'resume' | 'unpublish' | 'archive' | 'unarchive';

/** `to` is SQL. The live version stays on the item, except after `unpublish`: then only the history has it. */
const STAGE_CHANGES: Record<StageAction, { from: GuideStage[]; to: string; refusal: string }> = {
  pause: { from: ['published'], to: `'paused'`, refusal: 'is not live, so it cannot be paused.' },
  resume: { from: ['paused'], to: `'published'`, refusal: 'is not paused, so it cannot be resumed.' },
  unpublish: { from: ['published', 'paused'], to: `'draft'`, refusal: 'is not published.' },
  archive: { from: ['draft', 'published', 'paused'], to: `'archived'`, refusal: 'is already archived.' },
  // Never straight back to people.
  unarchive: { from: ['archived'], to: `case when live_version_id is null then 'draft' else 'paused' end`, refusal: 'is not archived.' },
};

/** The name to show for a row of `accounts`. */
export const NAME = (account: string) => `coalesce(nullif(${account}.name, ''), ${account}.email)`;
/** For `content_items i` and its live version: a draft up to this revision has nothing to publish. Null without one. */
const PUBLISHED_REVISION = (live: string) => `case when ${live}.id is not null then greatest(${live}.draft_revision, i.discarded_revision) end`;
/** For `content_items i` and its live version: whether the draft or a translation has something to publish. Null without one. */
export const WAITS = (live: string) => `case when ${live}.id is not null then i.draft_revision > ${PUBLISHED_REVISION(live)} or ${TRANSLATIONS_WAIT(live)} end`;
/** For `content_items i`, its live version `v` and the account `a` that saved it. */
export const SAVED = `
  i.stage, coalesce(${WAITS('v')}, false) as "hasUnpublishedChanges",
  i.created_at as "createdAt", i.draft_saved_at as "savedAt", ${NAME('a')} as "savedBy"`;

export const missing = (kind: ContentKind) => new ApiError('not_found', `This ${kind} does not exist. It may have been deleted.`);

/** Until the transaction ends, nobody else changes or deletes this item. */
export async function lockItem(tx: Queryable, projectId: string, kind: ContentKind, id: string): Promise<GuideStage> {
  const [item] = await tx.query<{ stage: GuideStage }>('select stage from content_items where project_id = $1 and id = $2 and kind = $3 for update', [projectId, id, kind]);
  if (!item) throw missing(kind);
  return item.stage;
}

/** On an item that is locked. Refuses when someone saved after `revision`. */
export async function replaceDraft(
  tx: Queryable,
  { projectId, accountId, kind, id, revision, draft, name }: { projectId: string; accountId: string; kind: ContentKind; id: string; revision: number; draft: object; name?: string },
): Promise<void> {
  const saved = await tx.query(
    `update content_items set draft = $4, name = coalesce($6, name), draft_revision = draft_revision + 1, draft_saved_by = $5, draft_saved_at = now()
     where project_id = $1 and id = $2 and draft_revision = $3 returning id`,
    [projectId, id, revision, JSON.stringify(draft), accountId, name],
  );
  if (saved.length > 0) return;
  const [last] = await tx.query<{ name: string | null }>(`select ${NAME('a')} as name from content_items i left join accounts a on a.id = i.draft_saved_by where i.id = $1`, [id]);
  throw new ApiError('conflict', `${last?.name ?? 'Someone'} saved this ${kind} after you opened it. Reload to get the latest version.`);
}

/** Moves `savedAt`, but not the revision: a teammate can go on with the draft, which still has the name of who saved that. */
export async function translateItem(tx: Queryable, projectId: string, kind: ContentKind, id: string, language: string, lines: Record<string, TranslatedLine>): Promise<void> {
  await lockItem(tx, projectId, kind, id);
  await saveLines(tx, projectId, kind, id, language, lines);
  await tx.query('update content_items set draft_saved_at = now() where project_id = $1 and id = $2', [projectId, id]);
}

/** After `lockProject`. Gives the stages before and after. */
export async function changeStage(tx: Queryable, projectId: string, kind: ContentKind, id: string, action: StageAction): Promise<[before: GuideStage, after: GuideStage]> {
  const { from, to, refusal } = STAGE_CHANGES[action];
  const before = await lockItem(tx, projectId, kind, id);
  if (!from.includes(before)) throw new ApiError('conflict', `This ${kind} ${refusal}`);
  const [item] = await tx.query<{ stage: GuideStage }>(
    `update content_items set stage = (${to})::content_stage, live_version_id = case when $3 then null else live_version_id end
     where project_id = $1 and id = $2 returning stage`,
    [projectId, id, action === 'unpublish'],
  );
  return [before, item!.stage];
}

export async function versionBody<Body extends object>(db: Queryable, projectId: string, kind: ContentKind, id: string, number: number): Promise<Body> {
  const [version] = await db.query<{ body: Body }>('select body from content_versions where project_id = $1 and item_id = $2 and number = $3', [projectId, id, number]);
  if (!version) throw new ApiError('not_found', `This ${kind} has no such version.`);
  return version.body;
}

/** Newest first. */
export async function listVersions(db: Queryable, projectId: string, kind: ContentKind, id: string): Promise<GuideVersion[]> {
  const versions = await db.query<GuideVersion>(
    `select v.number, v.id is not distinct from i.live_version_id as "isLive", v.created_at as "publishedAt", ${NAME('a')} as "publishedBy"
     from content_versions v
     join content_items i on i.project_id = v.project_id and i.id = v.item_id and i.kind = $3
     left join accounts a on a.id = v.published_by
     where v.project_id = $1 and v.item_id = $2
     order by v.number desc`,
    [projectId, id, kind],
  );
  if (versions.length === 0) {
    const [item] = await db.query('select id from content_items where project_id = $1 and id = $2 and kind = $3', [projectId, id, kind]);
    if (!item) throw missing(kind);
  }
  return versions;
}

/** What publishing an article or an update would change, as sentences. `words` names each field of the draft. */
export function changedFields<Draft extends object>(live: Draft | null, draft: Draft, words: Record<keyof Draft, string>): string[] {
  if (!live) return ['Goes live for the first time'];
  return (Object.keys(words) as (keyof Draft)[]).filter((field) => !isDeepStrictEqual(live[field], draft[field])).map((field) => `Changed the ${words[field]}`);
}

/**
 * The number of the version that "Discard changes" puts back into the draft. On an item that is locked. Refuses when
 * nothing waits, for example because a teammate published the same changes in the meantime, or when something was saved
 * after `savedAt`: a translation does not raise the revision.
 */
export async function liveNumber(tx: Queryable, projectId: string, kind: ContentKind, id: string, savedAt?: string): Promise<number> {
  const [live] = await tx.query<{ number: number; waits: boolean; savedAt: Date | string }>(
    `select v.number, i.draft_saved_at as "savedAt", ${WAITS('v')} as waits from content_items i join content_versions v on v.id = i.live_version_id
     where i.project_id = $1 and i.id = $2 and i.stage <> 'archived'`,
    [projectId, id],
  );
  if (!live) throw new ApiError('conflict', `This ${kind} has no live version to go back to.`);
  if (!live.waits) throw new ApiError('conflict', `This ${kind} has no changes to discard. They may have been published already.`);
  if (savedAt && new Date(live.savedAt).getTime() !== Date.parse(savedAt)) throw new ApiError('conflict', `This ${kind} was saved after you opened it. Reload to get the latest version.`);
  return live.number;
}

/** After the live version was put back into the draft. */
export async function markDiscarded(tx: Queryable, projectId: string, kind: ContentKind, id: string): Promise<void> {
  await discardTranslations(tx, projectId, kind, id);
  await tx.query('update content_items set discarded_revision = draft_revision where project_id = $1 and id = $2', [projectId, id]);
}

/** The table is one of ours. Entries that are not named keep their place number. */
export async function saveOrder(tx: Queryable, table: 'collections' | 'articles' | 'update_labels', projectId: string, ids: string[]): Promise<void> {
  await tx.query(
    `update ${table} t set position = o.place from unnest($2::uuid[]) with ordinality o (id, place) where t.project_id = $1 and t.id = o.id`,
    [projectId, ids],
  );
}
