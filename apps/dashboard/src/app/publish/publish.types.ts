import type { FlowType, GuideStage, ItemProblems } from '@fnara/contracts';

export type ContentKind = 'guide' | 'article' | 'update';

/** A guide, article or update, as its list in the API has it. */
export interface PublishItem {
  id: string;
  kind: ContentKind;
  /** Of guides only. */
  type?: FlowType;
  name: string;
  stage: GuideStage;
  hasUnpublishedChanges: boolean;
  savedAt: string;
  savedBy: string | null;
}

/** A row of the Publish page. */
export interface PublishRow extends PublishItem {
  /** What publishing would change, as sentences. Null when they could not be loaded. */
  changes: string[] | null;
}

/** What `settle` found for the picked items. */
export interface Settled {
  /** Can be published together, now. */
  ready: string[];
  /** Of picked items that are left out. */
  problems: Map<string, ItemProblems>;
  /** Items that were not picked and that the change would break. While there are some, nothing can be published. */
  others: ItemProblems[];
}
