import { Injectable } from '@nestjs/common';
import type { CreateUpdate, DiscardChanges, GuideChanges, GuideTranslations, GuideVersion, SaveGuideDraft, SaveTranslation, Update, UpdateDraft, UpdateFilters, UpdateSummary } from '@fnara/contracts';
import { checkDraft, finishedUpdateSchema } from '@fnara/contracts/schemas';
import { changedFields, changeStage, listVersions, liveNumber, lockItem, markDiscarded, missing, replaceDraft, SAVED, type StageAction, translateItem, versionBody } from '../content/items.js';
import { changedLanguages, IN_USE, loadTranslations, type Texts, TRANSLATED } from '../content/translations.js';
import { Database, type Queryable } from '../database.js';
import { invalidInput } from '../http/input.pipe.js';
import { lockProject, requestRelease } from '../releases/release-requests.js';
import { isoDate, LABEL_IDS, updateBody } from './update-body.js';

const SUMMARY = `
  i.id, i.draft ->> 'title' as title, i.draft ->> 'summary' as summary, ${LABEL_IDS} as "labelIds", coalesce(${isoDate('p.publish_at')}, v.body ->> 'publishAt') as "publishAt", ${SAVED},
  (select jsonb_build_object('love', count(*) filter (where reaction = 'love'), 'neutral', count(*) filter (where reaction = 'neutral'), 'sad', count(*) filter (where reaction = 'sad'))
   from update_reactions where project_id = i.project_id and update_id = i.id) as reactions`;
const DRAFT = updateBody('p.publish_at');
const UPDATES = `
  content_items i
  join product_updates p on p.project_id = i.project_id and p.id = i.id
  left join content_versions v on v.id = i.live_version_id
  left join accounts a on a.id = i.draft_saved_by`;

/** Drafts, versions and stages work as they do for guides. Cover, labels and date belong to the draft, and are columns. */
@Injectable()
export class UpdatesService {
  constructor(private readonly db: Database) {}

  /** The newest date first, and before those the ones without a date. */
  list(projectId: string, { search, stage, label }: UpdateFilters): Promise<UpdateSummary[]> {
    return this.db.query<UpdateSummary>(
      `select ${SUMMARY} from ${UPDATES}
       where i.project_id = $1
         and ($2::text is null or position(lower($2) in lower((i.draft ->> 'title') || E'\\n' || (i.draft ->> 'summary'))) > 0)
         and ($3::content_stage is null or i.stage = $3)
         and ($4::uuid is null or exists (select from product_update_labels where project_id = $1 and update_id = i.id and label_id = $4))
       order by coalesce(p.publish_at, (v.body ->> 'publishAt')::timestamptz) desc nulls first, i.created_at desc, i.id`,
      [projectId, search?.trim(), stage, label],
    );
  }

  /** Give the transaction that changed the update, so that the answer holds that change and not a later one. */
  async one(projectId: string, id: string, db: Queryable = this.db): Promise<Update> {
    const [update] = await db.query<Update>(`select ${SUMMARY}, ${DRAFT} as draft, i.draft_revision as revision from ${UPDATES} where i.project_id = $1 and i.id = $2`, [projectId, id]);
    if (!update) throw missing('update');
    return update;
  }

  create(projectId: string, accountId: string, { title }: CreateUpdate): Promise<Update> {
    return this.db.transaction(async (tx) => {
      const [item] = await tx.query<{ id: string }>(
        `insert into content_items (project_id, kind, name, draft, draft_saved_by, created_by) values ($1, 'update', $2, $3, $4, $4) returning id`,
        [projectId, title, JSON.stringify({ title, summary: '', blocks: [] }), accountId],
      );
      await tx.query('insert into product_updates (id, project_id) values ($1, $2)', [item!.id, projectId]);
      return this.one(projectId, item!.id, tx);
    });
  }

  saveDraft(projectId: string, accountId: string, id: string, { revision, draft }: SaveGuideDraft): Promise<Update> {
    return this.db.transaction(async (tx) => {
      await lockItem(tx, projectId, 'update', id);
      const problems = checkDraft(finishedUpdateSchema, draft);
      if (problems.length > 0) throw invalidInput(problems.map(({ path, message }) => ({ path: ['draft', ...path], message })));
      const saved = await this.replace(tx, projectId, accountId, id, revision, draft as unknown as UpdateDraft);
      const { cover, labelIds } = draft as unknown as UpdateDraft;
      if (cover && !saved.draft.cover) throw invalidInput([{ path: ['draft', 'cover', 'assetId'], message: 'This picture does not exist. Upload it again.' }]);
      if (saved.labelIds.length < labelIds.length) throw invalidInput([{ path: ['draft', 'labelIds'], message: 'One of these labels does not exist. It may have been deleted.' }]);
      return saved;
    });
  }

  async translations(projectId: string, id: string): Promise<GuideTranslations> {
    await this.one(projectId, id);
    return loadTranslations(this.db, projectId, id);
  }

  saveTranslation(projectId: string, id: string, language: string, { lines }: SaveTranslation): Promise<Update> {
    return this.db.transaction(async (tx) => {
      await translateItem(tx, projectId, 'update', id, language, lines);
      return this.one(projectId, id, tx);
    });
  }

  /** A label or picture that is gone by now is left out. */
  restore(projectId: string, accountId: string, id: string, number: number, revision: number): Promise<Update> {
    return this.db.transaction(async (tx) => {
      await lockItem(tx, projectId, 'update', id);
      return this.replace(tx, projectId, accountId, id, revision, await versionBody<UpdateDraft>(tx, projectId, 'update', id, number));
    });
  }

  /** Puts the live version back into the draft. */
  discard(projectId: string, accountId: string, id: string, { revision, savedAt }: DiscardChanges): Promise<Update> {
    return this.db.transaction(async (tx) => {
      await lockItem(tx, projectId, 'update', id);
      const number = await liveNumber(tx, projectId, 'update', id, savedAt);
      await this.replace(tx, projectId, accountId, id, revision, await versionBody<UpdateDraft>(tx, projectId, 'update', id, number));
      await markDiscarded(tx, projectId, 'update', id);
      return this.one(projectId, id, tx);
    });
  }

  changeStage(projectId: string, accountId: string, id: string, action: StageAction): Promise<Update> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      if ((await changeStage(tx, projectId, 'update', id, action)).includes('published')) await requestRelease(tx, projectId, accountId);
      return this.one(projectId, id, tx);
    });
  }

  delete(projectId: string, accountId: string, id: string): Promise<void> {
    return this.db.transactionWithRetry(async (tx) => {
      await lockProject(tx, projectId);
      const stage = await lockItem(tx, projectId, 'update', id);
      await tx.query('delete from content_items where project_id = $1 and id = $2', [projectId, id]);
      if (stage === 'published') await requestRelease(tx, projectId, accountId);
    });
  }

  async changes(projectId: string, id: string): Promise<GuideChanges> {
    const [update] = await this.db.query<{ draft: UpdateDraft; live: UpdateDraft | null; texts: Texts; liveTexts: Texts }>(
      `select ${DRAFT} as draft, ${IN_USE(TRANSLATED)} as texts, ${IN_USE('v.translations')} as "liveTexts",
         -- A deleted label is gone from what people see too.
         v.body || jsonb_build_object('labelIds', (select coalesce(jsonb_agg(id), '[]') from update_labels where project_id = $1 and v.body -> 'labelIds' ? id::text)) as live
       from ${UPDATES} where i.project_id = $1 and i.id = $2`,
      [projectId, id],
    );
    if (!update) throw missing('update');
    const { draft, live, texts, liveTexts } = update;
    // Without a date, the one that people see stays. In both, labels can be in another order.
    const comparable = (body: UpdateDraft) => ({ ...body, publishAt: draft.publishAt && body.publishAt, labelIds: [...body.labelIds].sort() });
    const words = { title: 'title', summary: 'summary', blocks: 'content', cover: 'cover picture', labelIds: 'labels', publishAt: 'date' };
    return { changes: [...changedFields(live && comparable(live), comparable(draft), words), ...(live ? changedLanguages(liveTexts, texts) : [])] };
  }

  versions(projectId: string, id: string): Promise<GuideVersion[]> {
    return listVersions(this.db, projectId, 'update', id);
  }

  /** Labels and pictures of another project, or that are gone, are not taken in. */
  private async replace(tx: Queryable, projectId: string, accountId: string, id: string, revision: number, { title, summary, blocks, cover, labelIds, publishAt }: UpdateDraft): Promise<Update> {
    await replaceDraft(tx, { projectId, accountId, kind: 'update', id, revision, draft: { title, summary, blocks }, name: title.trim() || 'Untitled update' });
    await tx.query(
      `update product_updates set cover_alt = $4, publish_at = $5,
         cover_asset_id = (select id from assets where project_id = $1 and id = $3 and checked_at is not null for key share)
       where project_id = $1 and id = $2`,
      [projectId, id, cover?.assetId, cover?.alt ?? '', publishAt],
    );
    // Adding first: that waits for someone who deletes such a label, who may be waiting for the rows below.
    await tx.query(
      `insert into product_update_labels (project_id, update_id, label_id)
       select project_id, $2, id from update_labels where project_id = $1 and id = any($3::uuid[]) order by id for key share
       on conflict do nothing`,
      [projectId, id, labelIds],
    );
    await tx.query('delete from product_update_labels where project_id = $1 and update_id = $2 and label_id <> all($3::uuid[])', [projectId, id, labelIds]);
    return this.one(projectId, id, tx);
  }
}
