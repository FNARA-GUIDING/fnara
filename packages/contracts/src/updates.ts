/** What the dashboard, the public updates page and the API share about product updates. */
import type { Block } from './blocks.js';
import type { GuideStage } from './guides.js';
import type { Language, ProductUpdate, Theme } from './release.js';

export interface UpdateLabel {
  id: string;
  text: string;
  /** `#rrggbb` */
  color: string;
}

/** Changing or deleting a label also changes the updates that are live. */
export interface SaveUpdateLabel {
  text: string;
  color: string;
}

/** What an editor changes. May be unfinished, like the draft of a guide. */
export interface UpdateDraft {
  title: string;
  /** May be empty. */
  summary: string;
  blocks: Block[];
  /** `assetId` is the id of a `Picture`. */
  cover: { assetId: string; alt: string } | null;
  labelIds: string[];
  /** ISO date-time. Published with a date in the future, the update appears by itself at that time. Null: the moment it is published. */
  publishAt: string | null;
}

export type UpdateReaction = 'love' | 'neutral' | 'sad';

/** An update has the stages and the history of a guide (`GuideStage`, `GuideVersion`). */
export interface UpdateSummary {
  id: string;
  /** Of the draft, like the labels. */
  title: string;
  summary: string;
  stage: GuideStage;
  labelIds: string[];
  /** The date of the draft, or else the one people see. Null: not chosen and not published. */
  publishAt: string | null;
  hasUnpublishedChanges: boolean;
  createdAt: string;
  savedAt: string;
  savedBy: string | null;
  reactions: Record<UpdateReaction, number>;
}

export interface Update extends UpdateSummary {
  draft: UpdateDraft;
  /** Goes up with every save. Send it back with the next one. */
  revision: number;
}

export interface UpdateFilters {
  /** Part of the title or the summary. */
  search?: string;
  stage?: GuideStage;
  /** A label's id. */
  label?: string;
}

export interface CreateUpdate {
  title: string;
}

/** The public page at `/updates/<slug>`. Turned off, it is gone within a minute. */
export interface UpdatesPageSettings {
  /** 3 to 64 lowercase letters, digits and single dashes. Null: not chosen yet. */
  slug: string | null;
  title: string;
  enabled: boolean;
}

export interface SaveUpdatesPageSettings extends UpdatesPageSettings {
  slug: string;
}

/** What anyone can read, without signing in. In the asked language, line by line, or else in the main one. */
export interface PublicUpdatesPage {
  title: string;
  theme: Theme;
  language: Language;
  /** All that can be asked for, the main one first. */
  languages: Language[];
  /** Newest first, at most 1,000. None from the future. */
  updates: PublicUpdateSummary[];
}

export type PublicUpdateSummary = Omit<ProductUpdate, 'blocks'>;

/** From the public page. Null takes the reaction back. */
export interface PageReaction {
  /** A random id that the page keeps in the browser. One reaction for each. */
  visitorId: string;
  reaction: UpdateReaction | null;
}
