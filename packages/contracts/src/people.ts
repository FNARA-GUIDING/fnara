/** What the dashboard and the API share about people on the customer's site ("end users" in the database). */
import type { CheckResult, TargetingCheck } from './checks.js';
import type { EventPerson, SdkEventType, SurveyAnswer } from './events.js';
import type { FlowType, SurveyQuestion } from './flows.js';
import type { GuideStage } from './guides.js';
import type { ProgressState, Traits } from './person.js';
import type { PersonRules } from './targeting.js';

/** `new`: first seen in the last 7 days. `active`: seen in the last 30 days. `inactive`: not seen in the last 30 days. */
export type PeopleTab = 'all' | 'new' | 'active' | 'inactive';

/** Sent in the body, because a search is often a name or an email address and must not end up in logs of addresses. */
export interface PeopleFilters {
  /** Part of the id or of any trait, in capitals or not. */
  search?: string;
  tab?: PeopleTab;
  /** Rules about traits, with the same meaning as in the audience of a guide. */
  rules?: PersonRules;
}

export interface PeopleQuery extends PeopleFilters {
  /** From 1. */
  page?: number;
}

export interface PersonSummary {
  /** Ours. Use it in addresses. */
  id: string;
  /** `anonymous`: not signed in yet. */
  type: EventPerson['type'];
  /** The id that `identify` gave, or the random id of the browser. */
  externalId: string;
  traits: Traits;
  firstSeenAt: string;
  lastSeenAt: string;
  guidesCompleted: number;
}

export interface PeoplePage {
  /** Last seen first. */
  people: PersonSummary[];
  pageSize: number;
  /** For each tab, how many people match the search and the rules. */
  counts: Record<PeopleTab, number>;
}

/** An attribute that was seen, to choose from in a filter. */
export interface AttributeDefinition {
  name: string;
  /** Of the value that came last. */
  type: 'text' | 'number' | 'boolean' | 'date';
}

/** An event of the site itself that was seen, to choose from as what starts a guide. */
export interface EventDefinition {
  name: string;
}

export interface PersonProfile extends PersonSummary {
  guides: PersonGuide[];
  /** Newest first. */
  surveys: PersonSurvey[];
  /** The last 50 events, newest first. */
  activity: PersonActivity[];
}

/** A guide that was published, or that this person met before. */
export interface PersonGuide {
  id: string;
  name: string;
  type: FlowType;
  stage: GuideStage;
  /** Null: never shown to this person. */
  progress: {
    state: ProgressState;
    /** The tour step seen last. */
    stepId: string | null;
    completedItems: string[];
    timesShown: number;
    firstShownAt: string;
    lastShownAt: string;
    completedAt: string | null;
  } | null;
}

export interface PersonSurvey {
  id: string;
  guideId: string;
  guideName: string;
  startedAt: string;
  /** Null: still open. */
  completedAt: string | null;
  answers: {
    questionId: string;
    /** From the newest version of the survey that has it. Null when none does. */
    question: SurveyQuestion | null;
    answer: SurveyAnswer;
  }[];
}

export interface PersonActivity {
  id: string;
  type: SdkEventType;
  at: string;
  /** The guide or article. Null when there is none, or when it was deleted. */
  item: { id: string; name: string } | null;
  /** Id of the step, checklist item, hotspot, question or resource center section, depending on `type`. */
  partId: string | null;
  /** What the site calls the event, for `custom`. */
  name: string | null;
}

export interface PersonCheckQuery {
  /** Address of the page to check. */
  url?: string;
}

/** Would this person see this guide if they opened the page now? */
export interface PersonCheck {
  guide: { id: string; name: string; type: FlowType; stage: GuideStage };
  /** `failed` when a check failed, else `waiting` when one waits, else `passed`: the guide shows. */
  result: CheckResult;
  /** Without an address to check, the page rules wait and none has passed. */
  checks: PersonCheckItem[];
  /** Guides that would show first and use up the limit that this one waits for. */
  first: { id: string; name: string }[];
  /** When the person last sent the event that starts the guide. Null for another trigger, or when they never did. */
  lastEventAt: string | null;
}

export type PersonCheckItem =
  /** Is the guide in the release that websites have now? `waiting`: published, and the release is on its way. */
  | { type: 'live'; result: CheckResult; stage: GuideStage }
  | TargetingCheck;
