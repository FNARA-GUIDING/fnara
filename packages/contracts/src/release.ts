import type { Block } from './blocks.js';
import type { Flow } from './flows.js';

/** Small file at a fixed address. Names the release to load. */
export interface ReleasePointer {
  release: number;
  url: string;
}

/** Everything the SDK needs for one project. Public, and never changed after upload. */
export interface Release {
  /** An SDK that does not know this number must refuse the file. */
  schemaVersion: 1;
  number: number;
  theme: Theme;
  languages: Languages;
  frequency: FrequencyLimits;
  flows: Flow[];
  /** The newest 100. */
  updates: ProductUpdate[];
  articles: ArticleIndex;
}

export interface Theme {
  /** `#rrggbb` */
  accentColor: string;
  /** CSS `font-family` value. */
  fontFamily: string;
  /** Corner radius in pixels. */
  radius: number;
}

export interface Language {
  /** Such as `en` or `pt-BR`. */
  code: string;
  direction: 'ltr' | 'rtl';
}

export interface Languages {
  /** The language of the texts inside the release. */
  main: Language;
  translations: Translation[];
}

export interface Translation extends Language {
  /**
   * Translated texts. A missing key falls back to the main language.
   *
   * The key is the path to the text from the top of the release, with the `id` in place of the
   * list position: `flows.<flowId>.content.steps.<stepId>.blocks.<blockId>.text`,
   * `updates.<updateId>.title`, `articles.items.<articleId>.title`.
   * Inside an article: `articles.items.<articleId>.blocks.<blockId>.html`. Those are in its file, never in the release.
   */
  texts: Record<string, string>;
}

/** Limits for flows that start by themselves, except the resource center. Left out: no limit. */
export interface FrequencyLimits {
  /** Different flows in any 24 hours. */
  maxPerDay?: number;
  hoursBetween?: number;
}

export interface ProductUpdate {
  id: string;
  title: string;
  summary?: string;
  cover?: { url: string; alt: string };
  labels: { id: string; text: string; color: string }[];
  /** ISO date-time. May be in the future: hide the update until then. */
  publishAt: string;
  blocks: Block[];
}

/** Lists the articles. Their content and the search data are separate static files. */
export interface ArticleIndex {
  /** Only those with an article in them, or in a collection inside them. */
  collections: ArticleCollection[];
  items: ArticleEntry[];
  /** Language code to address of an `ArticleSearchFile`. Always has the main language when there are articles. */
  searchFiles: Record<string, string>;
}

export interface ArticleCollection {
  id: string;
  title: string;
  /** One level only: a parent has no parent itself. */
  parentId?: string;
}

export interface ArticleEntry {
  id: string;
  title: string;
  summary?: string;
  collectionId?: string;
  /** Language code to address of an `ArticleFile`. Always has the main language. Others only when something is translated. */
  files: Record<string, string>;
}

/** One article in one language. Public, and never changed after upload. */
export interface ArticleFile {
  id: string;
  title: string;
  summary?: string;
  /** Buttons only open a page or start a flow. Leave out one whose flow is not in the release: it may be paused. */
  blocks: ArticleBlock[];
}

export type ArticleBlock = Block | RichTextBlock;

/**
 * The only text that is markup. The API cleans it, so it can go into a page as it is. What is left:
 * - `h2` to `h4`, `p`, `br`, `hr`, `ul`, `ol`, `li`, `blockquote`, `pre`, `strong`, `em`, `u`, `s`, `code`
 * - `a` with an `href` that a button could open too
 * - `img` with `src` and `alt`
 * - `aside data-tone="info"`, `"tip"` or `"warning"`: a callout
 */
export interface RichTextBlock {
  type: 'html';
  id: string;
  html: string;
}

/** To search the articles in one language. Loaded when someone searches. */
export interface ArticleSearchFile {
  items: ArticleSearchEntry[];
}

export interface ArticleSearchEntry {
  id: string;
  title: string;
  summary?: string;
  /** Every word in the content once, in lowercase, with spaces between. Not a text to show. */
  words: string;
}
