import type { Block, OpenPageAction, StartFlowAction } from './blocks.js';
import type { ElementTarget } from './element.js';
import type { Targeting } from './targeting.js';

export type Size = 'small' | 'medium' | 'large';
export type Side = 'top' | 'right' | 'bottom' | 'left';
export type Corner = 'bottom-left' | 'bottom-right';

interface FlowBase {
  id: string;
  /** The published version that is live. */
  version: number;
  targeting: Targeting;
}

export interface TourFlow extends FlowBase {
  type: 'tour';
  content: TourContent;
}

export interface ChecklistFlow extends FlowBase {
  type: 'checklist';
  content: ChecklistContent;
}

export interface AnnouncementFlow extends FlowBase {
  type: 'announcement';
  content: AnnouncementContent;
}

export interface HotspotFlow extends FlowBase {
  type: 'hotspot';
  content: HotspotContent;
}

export interface SurveyFlow extends FlowBase {
  type: 'survey';
  content: SurveyContent;
}

export interface ResourceCenterFlow extends FlowBase {
  type: 'resource_center';
  content: ResourceCenterContent;
}

/**
 * A live flow, complete enough to show.
 *
 * A `done` button completes any flow that has one. Apart from that, a flow is completed when:
 * - `tour`: the person moves on from the last step, or `skipWhen` skips it.
 * - `checklist`: every item is done.
 * - `announcement`: never. Without a `done` button it can only be dismissed.
 * - `hotspot`: every hotspot was opened at least once.
 * - `survey`: the person sends the last question, answered or, when not required, left empty.
 * - `resource_center`: never.
 */
export type Flow = TourFlow | ChecklistFlow | AnnouncementFlow | HotspotFlow | SurveyFlow | ResourceCenterFlow;
export type FlowType = Flow['type'];

export interface TourContent {
  steps: TourStep[];
  showProgress: boolean;
  showBack: boolean;
}

export interface TourStep {
  id: string;
  /** The Next button is a button block. The player adds only Back, progress and close. */
  blocks: Block[];
  /** May be left out only with the `center` placement. */
  element?: ElementTarget;
  placement: 'auto' | Side | 'center';
  size: Size;
  /** Dim the page around the element. */
  dim: boolean;
  advance: StepAdvance;
  /** `wait`: wait for the element, then move on. `skip`: move on at once. `center`: show the card in the center, with a button to go on. */
  onMissing: 'wait' | 'skip' | 'center';
  /** Open something first, such as a menu that holds the element. */
  reveal?: { action: 'hover' | 'click'; element: ElementTarget };
  /** Skip the step when this element is, or is not, on the page. */
  skipWhen?: { is: 'present' | 'absent'; element: ElementTarget };
}

/** What moves to the next step. All but `button` act on the step's element. */
export type StepAdvance =
  | { type: 'button' }
  | { type: 'click' }
  | { type: 'hover' }
  /** The field holds at least `minLength` characters. */
  | { type: 'input'; minLength: number };

export interface ChecklistContent {
  title: string;
  text?: string;
  corner: Corner;
  items: ChecklistItem[];
  finishedMessage: string;
}

export interface ChecklistItem {
  id: string;
  title: string;
  text?: string;
  /** What a click on the item does. */
  action: { type: 'none' } | OpenPageAction | StartFlowAction;
  /** When the item counts as done. */
  doneWhen:
    | { type: 'item_clicked' }
    | { type: 'event'; name: string }
    /** See `Flow` for what completes each type. The flow must be able to complete, and checklists cannot wait for each other. */
    | { type: 'flow_completed'; flowId: string }
    | { type: 'element_clicked'; element: ElementTarget };
}

export type AnnouncementContent =
  | { format: 'modal'; size: Size; dismissible: boolean; blocks: Block[] }
  | {
      format: 'banner';
      position: 'top' | 'bottom';
      /** `over` covers the page, `push` moves it. */
      mode: 'over' | 'push';
      color: 'brand' | 'info' | 'success' | 'warning' | 'danger';
      /** `false` needs no closing button: an outage notice may stay until it is taken down. */
      dismissible: boolean;
      blocks: Block[];
    };

export interface HotspotContent {
  hotspots: Hotspot[];
}

export interface Hotspot {
  id: string;
  element: ElementTarget;
  style: 'dot' | 'icon';
  side: Side;
  /** Keyboard focus always opens it. */
  openOn: 'hover' | 'click';
  keepAfterOpen: boolean;
  blocks: Block[];
}

export interface SurveyContent {
  questions: SurveyQuestion[];
  thankYou: string;
}

interface QuestionBase {
  id: string;
  title: string;
  text?: string;
  required: boolean;
}

interface ScaleLabels {
  lowLabel?: string;
  highLabel?: string;
}

export interface NpsQuestion extends QuestionBase, ScaleLabels {
  type: 'nps';
}

export interface RatingQuestion extends QuestionBase, ScaleLabels {
  type: 'rating';
  points: 3 | 4 | 5 | 7 | 10;
}

export interface ChoiceQuestion extends QuestionBase {
  type: 'single_choice' | 'multiple_choice';
  options: { id: string; label: string }[];
}

export interface TextQuestion extends QuestionBase {
  type: 'text';
}

export type SurveyQuestion = NpsQuestion | RatingQuestion | ChoiceQuestion | TextQuestion;

/** One per project. */
export interface ResourceCenterContent {
  title: string;
  subtitle?: string;
  search: boolean;
  tabs: boolean;
  button: { label: string; corner: Corner };
  sections: ResourceSection[];
}

export type ResourceSection =
  | { type: 'flows'; id: string; title: string; items: { id: string; flowId: string; title: string; text?: string }[] }
  | { type: 'checklist'; id: string; title: string; flowId: string }
  /** Shows the release's `articles`. */
  | { type: 'articles'; id: string; title: string }
  /** Shows the release's `updates`. */
  | { type: 'updates'; id: string; title: string }
  | {
      type: 'links';
      id: string;
      title: string;
      items: { id: string; title: string; text?: string; url: string; newTab: boolean }[];
    }
  | { type: 'contact'; id: string; title: string; text?: string; buttonLabel: string; action: ContactAction };

export type ContactAction =
  /** A public address the customer chose to show. */
  | { type: 'email'; address: string }
  | { type: 'link'; url: string }
  /** The host page listens for this event, for example to open its chat. */
  | { type: 'event'; name: string };
