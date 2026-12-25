/** What the dashboard, the SDK with its studio, and the API share about picking elements on the customer's site. */
import type { ElementGrade, ElementTarget } from './element.js';
import type { FlowType } from './flows.js';
import type { GuideDraft } from './guides.js';

/**
 * The one element a studio link is for. The guide must already ask for it: the trigger starts on an element, the step has
 * a `reveal` or `skipWhen`, the checklist item is done when an element is clicked. A step's `element` can be new.
 */
export type StudioSlot =
  | { kind: 'trigger' }
  | { kind: 'step'; stepId: string; field: 'element' | 'reveal' | 'skipWhen' }
  | { kind: 'hotspot'; hotspotId: string }
  | { kind: 'item'; itemId: string };

/** `POST /v1/projects/:projectId/guides/:guideId/studio-links` */
export interface NewStudioLink {
  /** The page to open: https, or http on localhost, on an allowed website of the workspace. */
  pageUrl: string;
  slot: StudioSlot;
}

export interface StudioLink {
  /**
   * The page with the one-time token at the end of its fragment: `#fnara-studio=…`, or `&fnara-studio=…` after a fragment
   * that the address already had. It works once, within 5 minutes.
   */
  url: string;
}

/** `POST /sdk/studio/start` */
export interface StartStudio {
  projectKey: string;
  /** From the fragment of the link. */
  token: string;
}

/** `POST /sdk/studio/guide` and `POST /sdk/studio/end` */
export interface StudioSessionRequest {
  projectKey: string;
  session: string;
}

/** A picked element. One that was not found again cannot be saved. */
export interface StudioElement {
  selectors: ElementTarget['selectors'];
  grade: Exclude<ElementGrade, 'missing'>;
}

/** `POST /sdk/studio/element`: saves to the draft at once, on top of what others saved. */
export interface SetStudioElement extends StudioSessionRequest {
  element: StudioElement;
}

/** What a studio works with. */
export interface StudioGuide {
  guide: { [T in FlowType]: { name: string; type: T; draft: GuideDraft<T> } }[FlowType];
  slot: StudioSlot;
  /** Until the session ends, counted from this answer, so that the browser's clock does not matter. */
  expiresInSeconds: number;
}

/** Answer of `POST /sdk/studio/start`. */
export interface StudioSession extends StudioGuide {
  /** Secret: send it with every later call. */
  session: string;
}

/** What the SDK hands to the studio file, as `window.FnaraStudio.start(…)`. */
export interface StudioStart {
  projectKey: string;
  /** From the snippet. Without it the studio cannot reach the API, and says so. */
  apiUrl: string | undefined;
  /** From a link that was just opened. Undefined after a reload: then the session is in `sessionStorage`. */
  token: string | undefined;
  /** Where in `sessionStorage` the studio keeps the session, so that it goes on after a reload of this tab. */
  storageKey: string;
}
