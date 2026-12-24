/** What the dashboard and the API share about help articles and their collections. */
import type { ArticleBlock } from './release.js';
import type { GuideStage } from './guides.js';

export interface Collection {
  id: string;
  title: string;
  /** One level only: a parent has no parent itself. */
  parentId: string | null;
  /** Articles directly in it, also the ones that are not published. */
  articles: number;
}

export interface CreateCollection {
  title: string;
  parentId?: string | null;
}

export interface UpdateCollection {
  title?: string;
  /** Null: to the top level. */
  parentId?: string | null;
}

/** Collections inside it move up to the top level. */
export interface DeleteCollection {
  /**
   * `keep` moves its articles to the collection above it, or out of any collection. `delete` deletes them too.
   * Left out: refused with 409 when there are articles, with a message that says how many and where they would go.
   */
  articles?: 'keep' | 'delete';
}

export interface DeletedCollection {
  /** Articles that are in `movedTo` now. Null: in no collection. */
  movedArticles: number;
  movedTo: { id: string; title: string } | null;
  deletedArticles: number;
}

/** The new order, first to last. Name all entries of one list. */
export interface NewOrder {
  ids: string[];
}

/** What an editor changes. May be unfinished, like the draft of a guide. */
export interface ArticleDraft {
  title: string;
  /** One sentence for lists and search. May be empty. */
  summary: string;
  blocks: ArticleBlock[];
}

/** An article has the stages and the history of a guide (`GuideStage`, `GuideVersion`). */
export interface ArticleSummary {
  id: string;
  /** Of the draft. */
  title: string;
  summary: string;
  stage: GuideStage;
  collectionId: string | null;
  hasUnpublishedChanges: boolean;
  createdAt: string;
  savedAt: string;
  savedBy: string | null;
  feedback: { helpful: number; notHelpful: number };
}

export interface Article extends ArticleSummary {
  /** Rich text in it is clean: the API takes out what is not allowed when it saves. */
  draft: ArticleDraft;
  /** Goes up with every save. Send it back with the next one. */
  revision: number;
}

export interface ArticleFilters {
  /** Part of the title or the summary. */
  search?: string;
  stage?: GuideStage;
  /** A collection's id, or `none` for articles outside collections. */
  collection?: string;
}

export interface CreateArticle {
  title: string;
  collectionId?: string | null;
}

/** People see a move of a published article at once, without publishing. */
export interface UpdateArticle {
  /** Null: no collection. */
  collectionId: string | null;
}
