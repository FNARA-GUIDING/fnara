import type { UpdateReaction } from './updates.js';

interface EventBase {
  /** UUID made by the client. The same id counts once. */
  id: string;
  /** Number of the release the person was on. */
  release: number;
  /** Unix epoch milliseconds. */
  at: number;
}

interface FlowEventBase extends EventBase {
  flowId: string;
}

export type SdkEvent =
  | GuideShownEvent
  | StepViewedEvent
  | GuideCompletedEvent
  | GuideDismissedEvent
  | GuideLostEvent
  | ChecklistItemCompletedEvent
  | HotspotOpenedEvent
  | SurveyAnsweredEvent
  | ResourceClickedEvent
  | ArticleViewedEvent
  | HostEvent;
export type SdkEventType = SdkEvent['type'];

export interface GuideShownEvent extends FlowEventBase {
  type: 'guide_shown';
}

export interface StepViewedEvent extends FlowEventBase {
  type: 'step_viewed';
  stepId: string;
}

/** See `Flow` for what completes each type. */
export interface GuideCompletedEvent extends FlowEventBase {
  type: 'guide_completed';
}

export interface GuideDismissedEvent extends FlowEventBase {
  type: 'guide_dismissed';
  /** The tour step that was open. */
  stepId?: string;
}

/** The element was not found. */
export interface GuideLostEvent extends FlowEventBase {
  type: 'guide_lost';
  /** Id of the tour step or hotspot. */
  stepId: string;
}

export interface ChecklistItemCompletedEvent extends FlowEventBase {
  type: 'checklist_item_completed';
  itemId: string;
}

export interface HotspotOpenedEvent extends FlowEventBase {
  type: 'hotspot_opened';
  hotspotId: string;
}

/** Sent for each answer as it is given. */
export interface SurveyAnsweredEvent extends FlowEventBase {
  type: 'survey_answered';
  questionId: string;
  answer: SurveyAnswer;
}

/** NPS and rating: the number. One choice: the option id. Several choices: the option ids. Text: 1 to 2000 characters. */
export type SurveyAnswer = number | string | string[];

export interface ResourceClickedEvent extends FlowEventBase {
  type: 'resource_clicked';
  sectionId: string;
  /** Flow item, link or product update. Left out for the contact button and the checklist. */
  itemId?: string;
}

export interface ArticleViewedEvent extends EventBase {
  type: 'article_viewed';
  articleId: string;
}

/** The host page called `track(name)`. */
export interface HostEvent extends EventBase {
  type: 'custom';
  /** 1 to 100 characters, not blank. */
  name: string;
}

/** Who the events are about. `hash` signs the user id, as given to `identify`. */
export type EventPerson = { type: 'anonymous'; id: string } | { type: 'known'; id: string; hash?: string };

/** The key and the person are in the body because `sendBeacon` cannot set headers. */
export interface EventBatch {
  projectKey: string;
  person: EventPerson;
  /** 1 to 50 events. A larger batch is refused whole, a bad event is refused alone. */
  events: SdkEvent[];
}

/** Accepted events are stored a moment later. Send the same batch again only after an error: what arrived before counts once. */
export interface EventBatchAnswer {
  accepted: number;
  /** Not valid, or from a clock that is far off. Sending these again does not help. */
  refused: number;
}

/** `POST /sdk/article-feedback`: whether an article helped. The last answer of a person counts. */
export interface ArticleFeedbackRequest {
  projectKey: string;
  person: EventPerson;
  articleId: string;
  helpful: boolean;
}

/** `POST /sdk/update-reaction`. The last reaction of a person counts, and null takes it back. */
export interface UpdateReactionRequest {
  projectKey: string;
  person: EventPerson;
  updateId: string;
  reaction: UpdateReaction | null;
}
