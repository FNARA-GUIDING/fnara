/** What the dashboard, the studio and the API share about editing guides ("flows" in a release). */
import type { Flow, FlowType } from './flows.js';
import type { Language } from './release.js';
import type { Targeting } from './targeting.js';

/** Of guides, articles and updates. Only `published` ones are shown to people. A `paused` one keeps its live version for when it is resumed. */
export type GuideStage = 'draft' | 'published' | 'paused' | 'archived';

/**
 * What an editor changes. People see it only after it is published.
 *
 * It has the shape of a live flow but may be unfinished: an empty text, no steps yet, half an address, or an element
 * with no selectors and the grade `missing`. So do not open an address from a draft without checking it.
 */
export interface GuideDraft<T extends FlowType = FlowType> {
  targeting: Targeting;
  content: Extract<Flow, { type: T }>['content'];
}

export interface GuideSummary {
  id: string;
  name: string;
  type: FlowType;
  stage: GuideStage;
  folderId: string | null;
  /** The draft or its translations changed after the live version was made, and were not discarded since. Always false without a live version. */
  hasUnpublishedChanges: boolean;
  createdAt: string;
  savedAt: string;
  /** Name of the person who saved the draft last. Null when their account is gone. */
  savedBy: string | null;
  /** When the live version starts to show, when it has such a date. */
  startsAt: string | null;
}

/** One row of the list of guides. Numbers are people, since the guide was made. */
export interface GuideListItem extends GuideSummary {
  seen: number;
  completed: number;
  /** The guide is live and points at an element that a small change of the website can lose. */
  hardToFind: boolean;
}

export type Guide = {
  [T in FlowType]: GuideSummary & {
    type: T;
    draft: GuideDraft<T>;
    /** Goes up with every save. Send it back with the next one. */
    revision: number;
  };
}[FlowType];

/** A published version. It never changes. */
export interface GuideVersion {
  number: number;
  /** The version people see, or will see again when the guide is resumed. */
  isLive: boolean;
  publishedAt: string;
  publishedBy: string | null;
}

/** One line of the history of a guide. */
export interface GuideHistoryEntry extends GuideVersion {
  /** What it changed compared with the version before, as sentences to show. */
  changes: string[];
}

/** What publishing would change, as sentences to show. Empty when nothing would. */
export interface GuideChanges {
  changes: string[];
}

export interface Folder {
  id: string;
  name: string;
}

export interface GuideFilters {
  /** Part of the name. */
  search?: string;
  type?: FlowType;
  stage?: GuideStage;
  /** A folder's id, or `none` for guides outside folders. */
  folder?: string;
}

export interface CreateGuide {
  type: FlowType;
  name: string;
  folderId?: string | null;
}

export interface UpdateGuide {
  name?: string;
  /** Null: no folder. */
  folderId?: string | null;
}

/** Refused with 409 when `revision` is not the latest, so nobody overwrites a teammate. */
export interface SaveGuideDraft {
  revision: number;
  /** Checked against the type of the guide, or as an `ArticleDraft` or `UpdateDraft`. */
  draft: Record<string, unknown>;
}

export interface RestoreGuideVersion {
  /** Of the draft that is replaced. */
  revision: number;
}

/** One text of a draft in another language. */
export interface TranslatedLine {
  text: string;
  /** The text it was translated from. The line is outdated when that is no longer the text in the draft. */
  source: string;
}

/** The translations that wait next to a draft. They go live together with it. */
export interface GuideTranslations {
  /** The language of the draft. */
  main: Language;
  /** The other languages of the workspace. The keys of `lines` are those of `Translation`. A text without a line is not translated. */
  languages: (Language & { lines: Record<string, TranslatedLine> })[];
}

/** Only the lines that changed: the others stay, so two people can translate at the same time. An empty text removes the line. */
export interface SaveTranslation {
  lines: Record<string, TranslatedLine>;
}

/** Puts the live version and its translations back into the draft of a guide, article or update. */
export interface DiscardChanges extends RestoreGuideVersion {
  /** The `savedAt` that the person saw. Refused with 409 when something was saved since: translations have no revision. */
  savedAt?: string;
}

export interface SaveFolder {
  name: string;
}
