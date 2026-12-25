import { Injectable } from '@nestjs/common';
import type { Article, ArticleDraft, ArticleFilters, ArticleSummary, CreateArticle, DiscardChanges, GuideChanges, GuideVersion, SaveGuideDraft } from '@fnara/contracts';
import { checkDraft, finishedArticleSchema, MAX_HTML } from '@fnara/contracts/schemas';
import { cleanHtml } from '../content/clean-html.js';
import { changedFields, changeStage, listVersions, liveNumber, lockItem, markDiscarded, missing, replaceDraft, SAVED, saveOrder, type StageAction, versionBody } from '../content/items.js';
import { Database, type Queryable } from '../database.js';
import { invalidInput } from '../http/input.pipe.js';
import { lockProject, requestRelease } from '../releases/release-requests.js';

const SUMMARY = `
  i.id, i.draft ->> 'title' as title, i.draft ->> 'summary' as summary, c.collection_id as "collectionId", ${SAVED},
  (select jsonb_build_object('helpful', count(*) filter (where helpful), 'notHelpful', count(*) filter (where not helpful))
   from article_feedback where project_id = i.project_id and article_id = i.id) as feedback`;
const ARTICLES = `
  content_items i
  join articles c on c.project_id = i.project_id and c.id = i.id
  left join content_versions v on v.id = i.live_version_id
  left join accounts a on a.id = i.draft_saved_by`;

/** Drafts, versions and stages work as they do for guides. The collection and the order have no draft: people see a change at once. */
@Injectable()
export class ArticlesService {
  constructor(private readonly db: Database) {}

  /** In the order that people see: by collection, then as they were put. */
  list(projectId: string, { search, stage, collection }: ArticleFilters): Promise<ArticleSummary[]> {
    return this.db.query<ArticleSummary>(
      `select ${SUMMARY} from ${ARTICLES} left join collections k on k.id = c.collection_id
       where i.project_id = $1
         and ($2::text is null or position(lower($2) in lower((i.draft ->> 'title') || E'\\n' || (i.draft ->> 'summary'))) > 0)
         and ($3::content_stage is null or i.stage = $3)
         and ($4::text is null or case when $4 = 'none' then c.collection_id is null else c.collection_id::text = lower($4) end)
       order by k.position, k.id, c.position, i.created_at, i.id`,
      [projectId, search?.trim(), stage, collection],
    );
  }

  /** Give the transaction that changed the article, so that the answer holds that change and not a later one. */
  async one(projectId: string, id: string, db: Queryable = this.db): Promise<Article> {
    const [article] = await db.query<Article>(`select ${SUMMARY}, i.draft, i.draft_revision as revision from ${ARTICLES} where i.project_id = $1 and i.id = $2`, [projectId, id]);
    if (!article) throw missing('article');
    return article;
  }

  create(projectId: string, accountId: string, { title, collectionId = null }: CreateArticle): Promise<Article> {
    const draft: ArticleDraft = { title, summary: '', blocks: [] };
    return this.db.transaction(async (tx) => {
      const position = await nextPlace(tx, projectId, collectionId);
      const [item] = await tx.query<{ id: string }>(
        `insert into content_items (project_id, kind, name, draft, draft_saved_by, created_by) values ($1, 'article', $2, $3, $4, $4) returning id`,
        [projectId, title, JSON.stringify(draft), accountId],
      );
      await tx.query('insert into articles (id, project_id, collection_id, position) values ($1, $2, $3, $4)', [item!.id, projectId, collectionId, position]);
      return this.one(projectId, item!.id, tx);
    });
  }

  /** To the end of the collection. */
  move(projectId: string, accountId: string, id: string, collectionId: string | null): Promise<Article> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      const stage = await lockItem(tx, projectId, 'article', id);
      const position = await nextPlace(tx, projectId, collectionId);
      const moved = await tx.query(
        'update articles set collection_id = $3, position = $4 where project_id = $1 and id = $2 and collection_id is distinct from $3 returning id',
        [projectId, id, collectionId, position],
      );
      if (moved.length > 0 && stage === 'published') await requestRelease(tx, projectId, accountId);
      return this.one(projectId, id, tx);
    });
  }

  order(projectId: string, accountId: string, ids: string[]): Promise<void> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      await saveOrder(tx, 'articles', projectId, ids);
      await articlesChanged(tx, projectId, accountId);
    });
  }

  saveDraft(projectId: string, accountId: string, id: string, { revision, draft }: SaveGuideDraft): Promise<Article> {
    return this.db.transaction(async (tx) => {
      await lockItem(tx, projectId, 'article', id);
      const clean = withCleanHtml(draft);
      const problems = checkDraft(finishedArticleSchema, clean);
      if (problems.length > 0) throw invalidInput(problems.map(({ path, message }) => ({ path: ['draft', ...path], message })));
      return this.replace(tx, projectId, accountId, id, revision, clean as unknown as ArticleDraft);
    });
  }

  restore(projectId: string, accountId: string, id: string, number: number, revision: number): Promise<Article> {
    return this.db.transaction(async (tx) => {
      await lockItem(tx, projectId, 'article', id);
      return this.replace(tx, projectId, accountId, id, revision, await versionBody<ArticleDraft>(tx, projectId, 'article', id, number));
    });
  }

  /** Puts the live version back into the draft. */
  discard(projectId: string, accountId: string, id: string, { revision, savedAt }: DiscardChanges): Promise<Article> {
    return this.db.transaction(async (tx) => {
      await lockItem(tx, projectId, 'article', id);
      const number = await liveNumber(tx, projectId, 'article', id, savedAt);
      await this.replace(tx, projectId, accountId, id, revision, await versionBody<ArticleDraft>(tx, projectId, 'article', id, number));
      await markDiscarded(tx, projectId, 'article', id);
      return this.one(projectId, id, tx);
    });
  }

  changeStage(projectId: string, accountId: string, id: string, action: StageAction): Promise<Article> {
    return this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      if ((await changeStage(tx, projectId, 'article', id, action)).includes('published')) await requestRelease(tx, projectId, accountId);
      return this.one(projectId, id, tx);
    });
  }

  delete(projectId: string, accountId: string, id: string): Promise<void> {
    return this.db.transactionWithRetry(async (tx) => {
      await lockProject(tx, projectId);
      const stage = await lockItem(tx, projectId, 'article', id);
      await tx.query('delete from content_items where project_id = $1 and id = $2', [projectId, id]);
      if (stage === 'published') await requestRelease(tx, projectId, accountId);
    });
  }

  async changes(projectId: string, id: string): Promise<GuideChanges> {
    const [article] = await this.db.query<{ draft: ArticleDraft; live: ArticleDraft | null }>(`select i.draft, v.body as live from ${ARTICLES} where i.project_id = $1 and i.id = $2`, [projectId, id]);
    if (!article) throw missing('article');
    return { changes: changedFields(article.live, article.draft, { title: 'title', summary: 'summary', blocks: 'content' }) };
  }

  versions(projectId: string, id: string): Promise<GuideVersion[]> {
    return listVersions(this.db, projectId, 'article', id);
  }

  private async replace(tx: Queryable, projectId: string, accountId: string, id: string, revision: number, draft: ArticleDraft): Promise<Article> {
    await replaceDraft(tx, { projectId, accountId, kind: 'article', id, revision, draft, name: draft.title.trim() || 'Untitled article' });
    return this.one(projectId, id, tx);
  }
}

/** Before the draft is checked, so it can still be anything. A text that is too long stays, and is refused. */
function withCleanHtml(draft: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(draft['blocks'])) return draft;
  const clean = (block: { type?: unknown; html?: unknown } | null) =>
    block?.type === 'html' && typeof block.html === 'string' && block.html.length <= MAX_HTML ? { ...block, html: cleanHtml(block.html) } : block;
  return { ...draft, blocks: draft['blocks'].map(clean) };
}

/** Keeps the collection until the transaction ends. */
async function nextPlace(tx: Queryable, projectId: string, collectionId: string | null): Promise<number> {
  if (collectionId !== null) {
    const collections = await tx.query('select id from collections where project_id = $1 and id = $2 for key share', [projectId, collectionId]);
    if (collections.length === 0) throw invalidInput([{ path: ['collectionId'], message: 'This collection does not exist. It may have been deleted.' }]);
  }
  const [last] = await tx.query<{ place: number }>(
    'select coalesce(max(position), 0) + 1 as place from articles where project_id = $1 and collection_id is not distinct from $2',
    [projectId, collectionId],
  );
  return last!.place;
}

/** After a change to collections or their order. Asks for a release when people can see any of it. */
export async function articlesChanged(tx: Queryable, projectId: string, accountId: string): Promise<void> {
  const live = await tx.query(`select id from content_items where project_id = $1 and kind = 'article' and stage = 'published' limit 1`, [projectId]);
  if (live.length > 0) await requestRelease(tx, projectId, accountId);
}
