import { Injectable } from '@nestjs/common';
import type {
  CreateGuide,
  DiscardChanges,
  FlowType,
  Guide,
  GuideChanges,
  GuideFilters,
  GuideHistoryEntry,
  GuideListItem,
  GuideStage,
  GuideTranslations,
  SaveGuideDraft,
  SaveTranslation,
  UpdateGuide,
} from '@fnara/contracts';
import { checkGuideDraft } from '@fnara/contracts/schemas';
import { changeStage, listVersions, liveNumber, lockItem, markDiscarded, missing, replaceDraft, SAVED, type StageAction, versionBody } from '../content/items.js';
import { changedLanguages, copyTranslations, IN_USE, loadTranslations, saveLines, type Texts, TRANSLATED } from '../content/translations.js';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { invalidInput } from '../http/input.pipe.js';
import { loadLiveContent } from '../releases/live-content.js';
import { contentProblems } from '../releases/publish-checks.js';
import { lockProject, requestRelease } from '../releases/release-requests.js';
import { guidePersonDays } from '../results/summaries.js';
import { describeChanges } from './changes.js';
import { STARTERS } from './starters.js';

const SUMMARY = `i.id, i.name, f.type, f.folder_id as "folderId", v.body -> 'targeting' ->> 'startsAt' as "startsAt", ${SAVED}`;
const GUIDES = `
  content_items i
  join flows f on f.project_id = i.project_id and f.id = i.id
  left join content_versions v on v.id = i.live_version_id
  left join accounts a on a.id = i.draft_saved_by`;

const SHOWN_OR_COMPLETED = `('guide_shown', 'guide_completed')`;
const NOT_SUMMED_YET = `events e where e.project_id = $1 and e.occurred_at >= (select summed_until from summaries where project_id = $1) and e.type in ${SHOWN_OR_COMPLETED}`;
/**
 * The people of each guide in project `$1`, for all time, counted as the results count them: the rows of the summaries,
 * and the people of the events since the last run of the job who have no row yet. One statement sees one moment, so the
 * job can run at the same time.
 *
 * Each of those people is looked up by the key. A join makes the database read the summaries of the whole project.
 */
const PEOPLE = `
  select flow_id, coalesce(sum(people) filter (where type = 'guide_shown'), 0)::int as seen,
    coalesce(sum(people) filter (where type = 'guide_completed'), 0)::int as completed
  from (
    select flow_id, type, count(*) as people from guide_person_days where project_id = $1 and type in ${SHOWN_OR_COMPLETED} group by 1, 2
    union all
    select l.flow_id, l.type, count(*) from (${guidePersonDays(NOT_SUMMED_YET)}) l
    where (select true from guide_person_days d where d.project_id = l.project_id and d.flow_id = l.flow_id and d.type = l.type
      and d.part_id = l.part_id and d.item_id = l.item_id and d.end_user_id = l.end_user_id) is null
    group by 1, 2
  ) counted group by flow_id`;

/**
 * The draft is `content_items.draft`, and people see `live_version_id`. Only publishing (`Publisher`)
 * writes a version or moves that pointer to one. What changes the live guides also asks for a release.
 */
@Injectable()
export class GuidesService {
  constructor(private readonly db: Database) {}

  /** Last saved first. A person for whom a guide was reset stays counted: the numbers do not come from their progress. */
  list(projectId: string, { search, type, stage, folder }: GuideFilters): Promise<GuideListItem[]> {
    return this.db.query<GuideListItem>(
      `select ${SUMMARY}, coalesce(p.seen, 0) as seen, coalesce(p.completed, 0) as completed,
         i.stage = 'published' and coalesce(jsonb_path_exists(v.body, '$.**.grade ? (@ == "fragile")'), false) as "hardToFind"
       from ${GUIDES}
       left join (${PEOPLE}) p on p.flow_id = i.id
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
    if (!guide) throw missing('guide');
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
      const copy = await this.add(tx, projectId, accountId, { type, name: `${[...name].slice(0, 190).join('')} (copy)`, folderId, draft });
      await copyTranslations(tx, projectId, id, copy.id);
      return copy;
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

  async translations(projectId: string, id: string): Promise<GuideTranslations> {
    await this.one(projectId, id);
    return loadTranslations(this.db, projectId, id);
  }

  /** Moves `savedAt`, but not the revision: a teammate can go on with the draft, which still has the name of who saved that. */
  saveTranslation(projectId: string, id: string, language: string, { lines }: SaveTranslation): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      await lock(tx, projectId, id);
      await saveLines(tx, projectId, 'guide', id, language, lines);
      await tx.query('update content_items set draft_saved_at = now() where project_id = $1 and id = $2', [projectId, id]);
      return this.one(projectId, id, tx);
    });
  }

  restore(projectId: string, accountId: string, id: string, number: number, revision: number): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      await lock(tx, projectId, id);
      return this.replaceDraft(tx, projectId, accountId, id, revision, await versionBody(tx, projectId, 'guide', id, number));
    });
  }

  /** Puts the live version back into the draft. */
  discard(projectId: string, accountId: string, id: string, { revision, savedAt }: DiscardChanges): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      await lock(tx, projectId, id);
      const number = await liveNumber(tx, projectId, 'guide', id, savedAt);
      await this.replaceDraft(tx, projectId, accountId, id, revision, await versionBody(tx, projectId, 'guide', id, number));
      await markDiscarded(tx, projectId, 'guide', id);
      return this.one(projectId, id, tx);
    });
  }

  changeStage(projectId: string, accountId: string, id: string, action: StageAction): Promise<Guide> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      const [before, after] = await changeStage(tx, projectId, 'guide', id, action);
      if (after === 'published') await checkTogether(tx, projectId, id);
      if (before === 'published' || after === 'published') await requestRelease(tx, projectId, accountId);
      return this.one(projectId, id, tx);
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
    const [guide] = await this.db.query<{ type: FlowType; draft: object; live: object | null; texts: Texts; liveTexts: Texts }>(
      `select f.type, i.draft, v.body as live, ${IN_USE(TRANSLATED)} as texts, ${IN_USE('v.translations')} as "liveTexts" from ${GUIDES} where i.project_id = $1 and i.id = $2`,
      [projectId, id],
    );
    if (!guide) throw missing('guide');
    const { type, draft, live, texts, liveTexts } = guide;
    return { changes: live ? [...describeChanges(type, live, draft), ...changedLanguages(liveTexts, texts)] : ['Goes live for the first time'] };
  }

  /** Newest first. */
  async versions(projectId: string, id: string): Promise<GuideHistoryEntry[]> {
    const versions = await listVersions(this.db, projectId, 'guide', id);
    const bodies = await this.db.query<{ number: number; type: FlowType; body: object; translations: Texts }>(
      `select v.number, f.type, v.body, v.translations from content_versions v join flows f on f.project_id = v.project_id and f.id = v.item_id
       where v.project_id = $1 and v.item_id = $2 order by v.number`,
      [projectId, id],
    );
    const changes = new Map(
      bodies.map(({ number, type, body, translations }, i) => {
        const before = bodies[i - 1];
        return [number, before ? [...describeChanges(type, before.body, body), ...changedLanguages(before.translations, translations)] : ['Published for the first time']];
      }),
    );
    return versions.map((version) => ({ ...version, changes: changes.get(version.number) ?? [] }));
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
    await replaceDraft(tx, { projectId, accountId, kind: 'guide', id, revision, draft });
    return this.one(projectId, id, tx);
  }
}

/** Until the transaction ends, nobody else changes or deletes this guide. */
async function lock(tx: Queryable, projectId: string, id: string): Promise<{ type: FlowType; stage: GuideStage }> {
  const stage = await lockItem(tx, projectId, 'guide', id);
  const [flow] = await tx.query<{ type: FlowType }>('select type from flows where project_id = $1 and id = $2', [projectId, id]);
  return { type: flow!.type, stage };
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

function stillUsed(names: string[]): string {
  const shown = names.slice(0, 3).map((name) => `"${name}"`);
  if (names.length > 3) shown.push(`${names.length - 3} more`);
  const list = new Intl.ListFormat('en').format(shown);
  return `This guide is started by ${list}. Remove it there first, and publish that change if it is live.`;
}
