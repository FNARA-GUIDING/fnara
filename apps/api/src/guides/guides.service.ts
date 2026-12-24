import { Injectable } from '@nestjs/common';
import type {
  CreateGuide,
  FlowType,
  Guide,
  GuideChanges,
  GuideFilters,
  GuideStage,
  GuideSummary,
  GuideVersion,
  SaveGuideDraft,
  UpdateGuide,
} from '@fnara/contracts';
import { checkGuideDraft } from '@fnara/contracts/schemas';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { invalidInput } from '../http/input.pipe.js';
import { loadLiveContent } from '../releases/live-content.js';
import { contentProblems } from '../releases/publish-checks.js';
import { lockProject, requestRelease } from '../releases/release-requests.js';
import { describeChanges } from './changes.js';
import { STARTERS } from './starters.js';

const NAME = (account: string) => `coalesce(nullif(${account}.name, ''), ${account}.email)`;
const SUMMARY = `
  i.id, i.name, f.type, i.stage, f.folder_id as "folderId", coalesce(i.draft_revision > v.draft_revision, false) as "hasUnpublishedChanges",
  i.created_at as "createdAt", i.draft_saved_at as "savedAt", ${NAME('a')} as "savedBy"`;
const GUIDES = `
  content_items i
  join flows f on f.project_id = i.project_id and f.id = i.id
  left join content_versions v on v.id = i.live_version_id
  left join accounts a on a.id = i.draft_saved_by`;

type StageAction = 'pause' | 'resume' | 'unpublish' | 'archive' | 'unarchive';
/** `to` is SQL. The live version stays on the guide, except after `unpublish`: then only the history has it. */
const STAGE_CHANGES: Record<StageAction, { from: GuideStage[]; to: string; refusal: string }> = {
  pause: { from: ['published'], to: `'paused'`, refusal: 'This guide is not live, so it cannot be paused.' },
  resume: { from: ['paused'], to: `'published'`, refusal: 'This guide is not paused, so it cannot be resumed.' },
  unpublish: { from: ['published', 'paused'], to: `'draft'`, refusal: 'This guide is not published.' },
  archive: { from: ['draft', 'published', 'paused'], to: `'archived'`, refusal: 'This guide is already archived.' },
  // Never straight back to people.
  unarchive: {
    from: ['archived'],
    to: `case when live_version_id is null then 'draft' else 'paused' end`,
    refusal: 'This guide is not archived.',
  },
};

/**
 * The draft is `content_items.draft`, and people see `live_version_id`. Only publishing (`Publisher`)
 * writes a version or moves that pointer to one. What changes the live guides also asks for a release.
 */
@Injectable()
export class GuidesService {
  constructor(private readonly db: Database) {}

  /** Last saved first. */
  list(projectId: string, { search, type, stage, folder }: GuideFilters): Promise<GuideSummary[]> {
    return this.db.query<GuideSummary>(
      `select ${SUMMARY} from ${GUIDES}
       where i.project_id = $1 and i.kind = 'guide'
         and ($2::text is null or position(lower($2) in lower(i.name)) > 0)
         and ($3::flow_type is null or f.type = $3)
         and ($4::content_stage is null or i.stage = $4)
         and ($5::text is null or case when $5 = 'none' then f.folder_id is null else f.folder_id::text = lower($5) end)
       order by i.draft_saved_at desc, i.id`,
      [projectId, search?.trim(), type, stage, folder],
    );
  }

  /** Give the transaction that changed the guide, so that the answer holds that change and not a later one. */
  async one(projectId: string, id: string, db: Queryable = this.db): Promise<Guide> {
    const [guide] = await db.query<Guide>(
      `select ${SUMMARY}, i.draft, i.draft_revision as revision from ${GUIDES} where i.project_id = $1 and i.id = $2`,
      [projectId, id],
    );
    if (!guide) throw noGuide();
    return guide;
  }

  create(projectId: string, accountId: string, { type, name, folderId = null }: CreateGuide): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      await checkFolder(tx, projectId, folderId);
      return this.add(tx, projectId, accountId, { type, name, folderId, draft: STARTERS[type] });
    });
  }

  /** Copies the draft. The copy starts without a live version or history. */
  duplicate(projectId: string, accountId: string, id: string): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      const { type, name, folderId, draft } = await this.one(projectId, id, tx);
      await checkFolder(tx, projectId, folderId);
      return this.add(tx, projectId, accountId, { type, name: `${[...name].slice(0, 190).join('')} (copy)`, folderId, draft });
    });
  }

  update(projectId: string, id: string, { name, folderId }: UpdateGuide): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      await lock(tx, projectId, id);
      if (name !== undefined) await tx.query('update content_items set name = $3 where project_id = $1 and id = $2', [projectId, id, name]);
      if (folderId !== undefined) {
        await checkFolder(tx, projectId, folderId);
        await tx.query('update flows set folder_id = $3 where project_id = $1 and id = $2', [projectId, id, folderId]);
      }
      return this.one(projectId, id, tx);
    });
  }

  saveDraft(projectId: string, accountId: string, id: string, { revision, draft }: SaveGuideDraft): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      const { type } = await lock(tx, projectId, id);
      const problems = checkGuideDraft(type, draft);
      if (problems.length > 0) throw invalidInput(problems.map(({ path, message }) => ({ path: ['draft', ...path], message })));
      return this.replaceDraft(tx, projectId, accountId, id, revision, draft);
    });
  }

  restore(projectId: string, accountId: string, id: string, number: number, revision: number): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      await lock(tx, projectId, id);
      const [version] = await tx.query<{ body: object }>(
        'select body from content_versions where project_id = $1 and item_id = $2 and number = $3',
        [projectId, id, number],
      );
      if (!version) throw new ApiError('not_found', 'This guide has no such version.');
      return this.replaceDraft(tx, projectId, accountId, id, revision, version.body);
    });
  }

  changeStage(projectId: string, accountId: string, id: string, action: StageAction): Promise<Guide> {
    const { from, to, refusal } = STAGE_CHANGES[action];
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      const { stage } = await lock(tx, projectId, id);
      if (!from.includes(stage)) throw new ApiError('conflict', refusal);
      await tx.query(
        `update content_items set stage = (${to})::content_stage, live_version_id = case when $3 then null else live_version_id end
         where project_id = $1 and id = $2`,
        [projectId, id, action === 'unpublish'],
      );
      const guide = await this.one(projectId, id, tx);
      if (guide.stage === 'published') await checkTogether(tx, projectId, id);
      if (stage === 'published' || guide.stage === 'published') await requestRelease(tx, projectId, accountId);
      return guide;
    });
  }

  delete(projectId: string, accountId: string, id: string): Promise<void> {
    return this.db.transactionWithRetry(async (tx) => {
      await lockProject(tx, projectId);
      const { stage } = await lock(tx, projectId, id);
      // Buttons, checklist items and the resource center all name the other guide in `flowId`.
      const users = await tx.query<{ name: string }>(
        `select i.name from content_items i left join content_versions v on v.id = i.live_version_id
         where i.project_id = $1 and i.id <> $2 and (
           jsonb_path_exists(i.draft, '$.**.flowId ? (@ == $id)', jsonb_build_object('id', $2::uuid::text))
           or jsonb_path_exists(v.body, '$.**.flowId ? (@ == $id)', jsonb_build_object('id', $2::uuid::text)))
         order by i.name, i.id`,
        [projectId, id],
      );
      if (users.length > 0) throw new ApiError('conflict', stillUsed(users.map((user) => user.name)));
      await tx.query('delete from content_items where project_id = $1 and id = $2', [projectId, id]);
      if (stage === 'published') await requestRelease(tx, projectId, accountId);
    });
  }

  async changes(projectId: string, id: string): Promise<GuideChanges> {
    const [guide] = await this.db.query<{ type: FlowType; draft: object; live: object | null }>(
      `select f.type, i.draft, v.body as live from ${GUIDES} where i.project_id = $1 and i.id = $2`,
      [projectId, id],
    );
    if (!guide) throw noGuide();
    const { type, draft, live } = guide;
    return { changes: live ? describeChanges(type, live, draft) : ['Goes live for the first time'] };
  }

  /** Newest first. */
  async versions(projectId: string, id: string): Promise<GuideVersion[]> {
    const versions = await this.db.query<GuideVersion>(
      `select v.number, v.id is not distinct from i.live_version_id as "isLive", v.created_at as "publishedAt", ${NAME('a')} as "publishedBy"
       from content_versions v
       join content_items i on i.project_id = v.project_id and i.id = v.item_id and i.kind = 'guide'
       left join accounts a on a.id = v.published_by
       where v.project_id = $1 and v.item_id = $2
       order by v.number desc`,
      [projectId, id],
    );
    if (versions.length === 0) await this.one(projectId, id);
    return versions;
  }

  private async add(
    tx: Queryable,
    projectId: string,
    accountId: string,
    { type, name, folderId, draft }: Pick<Guide, 'type' | 'name' | 'folderId'> & { draft: object },
  ): Promise<Guide> {
    const [item] = await tx.query<{ id: string }>(
      `insert into content_items (project_id, kind, name, draft, draft_saved_by, created_by) values ($1, 'guide', $2, $3, $4, $4) returning id`,
      [projectId, name, JSON.stringify(draft), accountId],
    );
    await tx.query('insert into flows (id, project_id, type, folder_id) values ($1, $2, $3, $4)', [item!.id, projectId, type, folderId]);
    return this.one(projectId, item!.id, tx);
  }

  /** On a guide that is locked. */
  private async replaceDraft(tx: Queryable, projectId: string, accountId: string, id: string, revision: number, draft: object): Promise<Guide> {
    const saved = await tx.query(
      `update content_items set draft = $4, draft_revision = draft_revision + 1, draft_saved_by = $5, draft_saved_at = now()
       where project_id = $1 and id = $2 and draft_revision = $3 returning id`,
      [projectId, id, revision, JSON.stringify(draft), accountId],
    );
    const guide = await this.one(projectId, id, tx);
    if (saved.length === 0) {
      throw new ApiError('conflict', `${guide.savedBy ?? 'Someone'} saved this guide after you opened it. Reload to get the latest version.`);
    }
    return guide;
  }
}

/** Until the transaction ends, nobody else changes or deletes this guide. */
async function lock(tx: Queryable, projectId: string, id: string): Promise<{ type: FlowType; stage: GuideStage }> {
  const [guide] = await tx.query<{ type: FlowType; stage: GuideStage }>(
    `select f.type, i.stage from content_items i join flows f on f.project_id = i.project_id and f.id = i.id
     where i.project_id = $1 and i.id = $2 for update of i`,
    [projectId, id],
  );
  if (!guide) throw noGuide();
  return guide;
}

/** Others may have gone live while this guide was paused, such as another resource center. */
async function checkTogether(tx: Queryable, projectId: string, id: string): Promise<void> {
  const [item] = contentProblems(await loadLiveContent(tx, projectId), [id]);
  if (item) throw new ApiError('conflict', `This guide cannot be resumed. "${item.name}": ${item.problems[0]!.message}`);
}

/** Keeps the folder until the transaction ends. */
async function checkFolder(tx: Queryable, projectId: string, folderId: string | null): Promise<void> {
  if (folderId === null) return;
  const folders = await tx.query('select id from folders where project_id = $1 and id = $2 for key share', [projectId, folderId]);
  if (folders.length === 0) throw invalidInput([{ path: ['folderId'], message: 'This folder does not exist. It may have been deleted.' }]);
}

const noGuide = () => new ApiError('not_found', 'This guide does not exist. It may have been deleted.');

function stillUsed(names: string[]): string {
  const shown = names.slice(0, 3).map((name) => `"${name}"`);
  if (names.length > 3) shown.push(`${names.length - 3} more`);
  const list = new Intl.ListFormat('en').format(shown);
  return `This guide is started by ${list}. Remove it there first, and publish that change if it is live.`;
}
