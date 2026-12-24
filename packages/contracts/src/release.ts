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
  collections: ArticleCollection[];
  items: ArticleEntry[];
  /** Language code to address. Always has the main language when there are articles. */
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
  collectionId?: string;
  /** Language code to address. Always has the main language. */
  files: Record<string, string>;
}
