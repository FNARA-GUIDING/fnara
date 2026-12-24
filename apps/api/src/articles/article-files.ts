import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ArticleBlock, ArticleDraft, ArticleFile, ArticleIndex, ArticleSearchEntry, Language } from '@fnara/contracts';
import { articleFileSchema, articleSearchFileSchema } from '@fnara/contracts/schemas';
import { cleanHtml, textOf } from '../content/clean-html.js';
import { localized } from '../content/localized.js';
import { Database, type Queryable } from '../database.js';
import { ReleaseFiles } from '../releases/release-files.js';

/** The live version of an article, without its content. */
export interface LiveArticle {
  id: string;
  name: string;
  versionId: string;
  version: number;
  title: string;
  summary: string;
  collectionId: string | null;
  /** Language code to the translated title and summary. Also has the languages where only the content is translated. */
  translations: Record<string, Record<string, string>>;
}

export interface LiveCollection {
  id: string;
  title: string;
  parentId: string | null;
}

/** Raise this when the same version of an article has to give another file. Files that are there are never written again. */
const FORMAT = 1;
/** Articles in memory at a time. Their files are written side by side. */
const BATCH = 20;

/** Without a code: the texts as they were written. The name says all that the content depends on. */
const articlePath = ({ id, version }: Pick<LiveArticle, 'id' | 'version'>, code?: string) => `articles/${FORMAT}/${id}/${version}${code ? `.${code}` : ''}.json`;
function searchPath(articles: LiveArticle[], code?: string): string {
  const versions = articles.map(({ versionId }) => versionId).sort().join();
  return `articles/${FORMAT}/search/${createHash('sha256').update(versions).digest('hex').slice(0, 32)}${code ? `.${code}` : ''}.json`;
}

interface Content {
  languages: (Language & { isMain: boolean })[];
  articles: LiveArticle[];
  collections: LiveCollection[];
}
/** The languages that have files of their own next to the main one. */
const translated = (content: Content, articles: LiveArticle[]) => content.languages.filter(({ code, isMain }) => !isMain && articles.some(({ translations }) => Object.hasOwn(translations, code))).map(({ code }) => code);

/** What the release says about articles. `urlOf` makes an address from a path. */
export function articleIndex(content: Content, mainCode: string, urlOf: (path: string) => string): ArticleIndex {
  const { articles, collections } = content;
  const files = (codes: string[], path: (code?: string) => string) => Object.fromEntries([[mainCode, urlOf(path())], ...codes.map((code) => [code, urlOf(path(code))])]) as Record<string, string>;
  const used = new Set(articles.map(({ collectionId }) => collectionId));
  return {
    collections: collections
      .filter(({ id }) => used.has(id) || collections.some((inside) => inside.parentId === id && used.has(inside.id)))
      .map(({ id, title, parentId }) => ({ id, title, ...(parentId !== null && { parentId }) })),
    items: articles.map((article) => ({
      id: article.id,
      title: article.title,
      ...(article.summary.trim() && { summary: article.summary }),
      ...(article.collectionId !== null && { collectionId: article.collectionId }),
      files: files(translated(content, [article]), (code) => articlePath(article, code)),
    })),
    searchFiles: articles.length > 0 ? files(translated(content, articles), (code) => searchPath(articles, code)) : {},
  };
}

/** Cleaned here too: a translation or an old version did not go through the editor's save. */
export function articleFile(id: string, body: ArticleDraft, texts: Record<string, string> = {}): ArticleFile {
  const { title, summary, blocks } = localized(body, `articles.items.${id}`, texts);
  return {
    id,
    title,
    ...(summary?.trim() && { summary }),
    blocks: blocks.map((block) => (block.type === 'html' ? { ...block, html: cleanHtml(block.html) } : block)),
  };
}

export function searchEntry({ id, title, summary, blocks }: ArticleFile): ArticleSearchEntry {
  const words = blocks.map(wordsIn).join(' ').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return { id, title, ...(summary && { summary }), words: [...new Set(words)].join(' ') };
}

function wordsIn(block: ArticleBlock): string {
  if (block.type === 'html') return textOf(block.html);
  if (block.type === 'heading' || block.type === 'text') return block.text;
  if (block.type === 'button') return block.label;
  return block.type === 'image' ? block.alt : '';
}

export interface ArticleVersion {
  /** Of the version. */
  id: string;
  itemId: string;
  body: ArticleDraft;
  translations: Record<string, Record<string, string>>;
}

export const loadVersions = (db: Queryable, versionIds: string[]) =>
  db.query<ArticleVersion>('select id, item_id as "itemId", body, translations from content_versions where id = any($1::uuid[])', [versionIds]);

/** Writes what the release points to. Versions never change, so what the live release already has is not even read. */
@Injectable()
export class ArticleFiles {
  constructor(
    private readonly db: Database,
    private readonly files: ReleaseFiles,
  ) {}

  /** `stillBusy` is called now and then: thousands of articles take a while. */
  async write(projectId: string, content: Content, stillBusy: () => Promise<unknown>): Promise<void> {
    if (content.articles.length === 0) return;
    const index = await this.files.liveArticles(projectId);
    const there = new Set([...(index?.items ?? []).map(({ files }) => files), index?.searchFiles ?? {}].flatMap((files) => Object.values(files)));
    const isMissing = (path: string) => !there.has(this.files.url(projectId, path));

    const searches = new Map<string | undefined, ArticleSearchEntry[]>();
    for (const code of [undefined, ...translated(content, content.articles)]) if (isMissing(searchPath(content.articles, code))) searches.set(code, []);
    const codesOf = (article: LiveArticle) => [undefined, ...translated(content, [article])];
    // A new search file needs the words of every article.
    const wanted = content.articles.filter((article) => searches.size > 0 || codesOf(article).some((code) => isMissing(articlePath(article, code))));

    for (let start = 0; start < wanted.length; start += BATCH) {
      const batch = wanted.slice(start, start + BATCH);
      const versions = new Map((await loadVersions(this.db, batch.map(({ versionId }) => versionId))).map((version) => [version.id, version]));
      await Promise.all(
        batch.flatMap((article) => {
          const version = versions.get(article.versionId);
          // Deleted a moment ago. That asked for a newer release.
          if (!version) throw new Error('An article was deleted during the build');
          const fileIn = (code?: string) => articleFileSchema.parse(articleFile(article.id, version.body, version.translations[code ?? '']));
          for (const [code, entries] of searches) entries.push(searchEntry(fileIn(code)));
          return codesOf(article)
            .filter((code) => isMissing(articlePath(article, code)))
            .map((code) => this.files.write(projectId, articlePath(article, code), fileIn(code)));
        }),
      );
      await stillBusy();
    }
    for (const [code, items] of searches) await this.files.write(projectId, searchPath(content.articles, code), articleSearchFileSchema.parse({ items }));
  }
}
