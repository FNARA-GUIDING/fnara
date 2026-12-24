/**
 * What the dashboard and the API share about results. Numbers are people, not events: someone who saw a guide ten times
 * counts once. A period is the last 7, 30 or 90 days in UTC, today included, and `before` is the same number of days before it.
 */
export type ResultsDays = 7 | 30 | 90;

export interface ResultsQuery {
  days: ResultsDays;
}

export interface Compared {
  now: number;
  before: number;
}

export interface Overview {
  days: ResultsDays;
  /** People who did anything that was reported. */
  active: Compared;
  /** People who saw a guide. */
  reached: Compared;
  /** People who completed a guide. */
  completed: Compared;
  /** Every day of the period, oldest first. */
  perDay: PeoplePerDay[];
  /** Most important first. */
  needsLook: NeedsLook[];
}

export interface PeoplePerDay {
  /** `2026-12-24` */
  day: string;
  reached: number;
  completed: number;
}

/** A published guide that may not work as it should. */
export type NeedsLook = { guideId: string; guideName: string } & (
  /** People for whom the element of a step or hotspot was not there, in the period and since the live version was published. */
  | { type: 'missing_element'; part: ResultPart; people: number }
  /** Nobody saw it in the period, and it was first published over a week ago. */
  | { type: 'no_views' }
  /** Languages with a text whose source changed after it was translated. */
  | { type: 'outdated_translation'; languages: string[] }
);

/** A step, item, hotspot, question or answer. Results belong to its id, so moving it keeps them. */
export interface ResultPart {
  id: string;
  /** Its title or first text. */
  name: string;
}

export interface PartResult extends ResultPart {
  people: number;
}

export interface ElementResult extends PartResult {
  /** People for whom its element was not on the page. */
  lost: number;
}

/** Parts are those of the live version, in its order. Without a live version: those of the draft. */
export type GuideResults = {
  days: ResultsDays;
  seen: Compared;
  completed: Compared;
  closed: Compared;
} & (
  | { type: 'announcement' }
  /** `people` saw the step. */
  | { type: 'tour'; steps: ElementResult[] }
  /** `people` finished the item. */
  | { type: 'checklist'; items: PartResult[] }
  /** `people` opened the hotspot. */
  | { type: 'hotspot'; hotspots: ElementResult[] }
  | { type: 'survey'; questions: QuestionResult[] }
  /** What people clicked, most used first. The id of the contact button and of the checklist is that of their section. */
  | { type: 'resource_center'; items: (PartResult & { sectionId: string })[] }
);

/** `people` answered it. Only the last answer of each person in the period counts. */
export type QuestionResult = PartResult &
  (
    | {
        type: 'nps';
        /** From -100 to 100: the percentage of 9 and 10 minus that of 0 to 6. Null without answers. */
        score: number | null;
        promoters: number;
        passives: number;
        detractors: number;
        /** People for each number from 0 to 10. */
        counts: number[];
      }
    | {
        type: 'rating';
        /** With one decimal. Null without answers. */
        average: number | null;
        /** People for each number from 1. */
        counts: number[];
      }
    | { type: 'single_choice' | 'multiple_choice'; options: PartResult[] }
    /** The texts are in the replies. */
    | { type: 'text' }
  );

/** What one person answered in one go, whenever that was. */
export interface SurveyReply {
  id: string;
  /** `externalId` is the id given to `identify`. Null for someone who never signed in. */
  person: { id: string; externalId: string | null };
  startedAt: string;
  /** Null when the person stopped before the end. */
  completedAt: string | null;
  /** In the order of the survey. Questions that were taken out of it come last. */
  answers: SurveyReplyAnswer[];
}

export interface SurveyReplyAnswer {
  questionId: string;
  question: string;
  /** Ready to show: the number, the text, or the names of the options. */
  answer: string;
}

export interface SurveyRepliesQuery {
  /** `next` of the page before. */
  after?: string;
}

export interface SurveyReplies {
  /** Newest first. */
  replies: SurveyReply[];
  /** Null on the last page. */
  next: string | null;
}
