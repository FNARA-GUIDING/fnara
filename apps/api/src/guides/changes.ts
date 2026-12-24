import { isDeepStrictEqual } from 'node:util';
import type {
  AnnouncementContent,
  ChecklistContent,
  ChecklistItem,
  FlowType,
  Hotspot,
  HotspotContent,
  ResourceCenterContent,
  ResourceSection,
  SurveyContent,
  SurveyQuestion,
  Targeting,
  TourContent,
  TourStep,
} from '@fnara/contracts';

type KeysOf<T> = T extends unknown ? keyof T : never;
type PartField = Exclude<KeysOf<TourStep | ChecklistItem | Hotspot | SurveyQuestion | ResourceSection>, 'id'>;
type ContentField = Exclude<
  KeysOf<TourContent | ChecklistContent | AnnouncementContent | HotspotContent | SurveyContent | ResourceCenterContent>,
  'steps' | 'items' | 'hotspots' | 'questions' | 'sections'
>;

// Records, so that a new field in the contracts does not compile until it has words here.
const PART_FIELDS: Record<PartField, string> = {
  title: 'title',
  text: 'text',
  blocks: 'content',
  element: 'element',
  placement: 'position',
  side: 'position',
  size: 'size',
  dim: 'dimmed page',
  advance: 'how it moves on',
  onMissing: 'what happens without the element',
  reveal: 'what opens first',
  skipWhen: 'when it is skipped',
  action: 'what a click does',
  doneWhen: 'when it is done',
  style: 'look',
  openOn: 'how it opens',
  keepAfterOpen: 'whether it stays',
  type: 'kind',
  required: 'whether an answer is needed',
  lowLabel: 'scale labels',
  highLabel: 'scale labels',
  points: 'scale',
  options: 'answers',
  items: 'links',
  flowId: 'checklist',
  buttonLabel: 'button',
};

const CONTENT_FIELDS: Record<ContentField, string> = {
  title: 'title',
  subtitle: 'subtitle',
  text: 'text',
  blocks: 'content',
  showProgress: 'progress',
  showBack: 'Back button',
  corner: 'position',
  position: 'position',
  finishedMessage: 'final message',
  thankYou: 'thank-you message',
  format: 'format',
  size: 'size',
  mode: 'whether it covers the page',
  color: 'color',
  dismissible: 'whether it can be closed',
  search: 'search',
  tabs: 'tabs',
  button: 'button',
};

const TARGETING_FIELDS: Record<keyof Targeting, string> = {
  pages: 'the pages it shows on',
  people: 'who sees it',
  trigger: 'what starts it',
  repeat: 'how often it shows',
  delaySeconds: 'the delay',
  priority: 'the priority',
  startsAt: 'the start or end date',
  endsAt: 'the start or end date',
};

/** The list that makes up a guide, and what one entry is called. */
const PARTS: Record<FlowType, { list: string; one: string; many: string } | undefined> = {
  tour: { list: 'steps', one: 'step', many: 'steps' },
  checklist: { list: 'items', one: 'item', many: 'items' },
  hotspot: { list: 'hotspots', one: 'hotspot', many: 'hotspots' },
  survey: { list: 'questions', one: 'question', many: 'questions' },
  resource_center: { list: 'sections', one: 'section', many: 'sections' },
  announcement: undefined,
};

type Fields = Record<string, unknown>;
type Part = Fields & { id: string };
type Body = { targeting?: unknown; content?: unknown };

/** What differs between the live version and the draft, as sentences. Bodies from before the contracts can lack any part. */
export function describeChanges(type: FlowType, live: Body, draft: Body): string[] {
  const [before, after] = [fields(live.content), fields(draft.content)];
  const parts = PARTS[type];
  const settings = changedFields(before, after, CONTENT_FIELDS, parts?.list);
  return [
    ...(parts ? partChanges(list(before[parts.list]), list(after[parts.list]), parts) : []),
    ...(settings.length > 0 ? [`Changed the guide: ${settings.join(', ')}`] : []),
    ...changedFields(fields(live.targeting), fields(draft.targeting), TARGETING_FIELDS).map((what) => `Changed ${what}`),
  ];
}

function partChanges(before: Part[], after: Part[], { one, many }: { one: string; many: string }): string[] {
  const old = new Map(before.map((part) => [part.id, part]));
  const current = new Set(after.map((part) => part.id));
  const changes: string[] = [];

  after.forEach((part, i) => {
    const was = old.get(part.id);
    if (!was) return changes.push(`Added ${one} ${label(part, i)}`);
    const what = changedFields(was, part, PART_FIELDS);
    if (what.length > 0) changes.push(`Changed ${one} ${label(part, i)}: ${what.join(', ')}`);
  });
  before.forEach((part, i) => {
    if (!current.has(part.id)) changes.push(`Removed ${one} ${label(part, i)}`);
  });

  const stayed = (parts: Part[]) => parts.map((part) => part.id).filter((id) => old.has(id) && current.has(id));
  if (!isDeepStrictEqual(stayed(before), stayed(after))) changes.push(`Changed the order of the ${many}`);
  return changes;
}

/** The words for the fields that differ, each once. */
function changedFields(before: Fields, after: Fields, words: Record<string, string>, except?: string): string[] {
  const keys = Object.keys({ ...before, ...after }).filter((key) => key !== except && !isDeepStrictEqual(before[key], after[key]));
  return [...new Set(keys.map((key) => words[key] ?? key))];
}

/** Its title, or else the first text in it, or else its place in the list. */
function label(part: Part, index: number): string {
  const texts = [part.title, ...list(part.blocks).map((block) => block.text)];
  const text = texts.find((t): t is string => typeof t === 'string' && t.trim() !== '')?.trim().replace(/\s+/g, ' ');
  if (!text) return String(index + 1);
  const letters = [...text];
  return `"${letters.length > 60 ? `${letters.slice(0, 59).join('')}…` : text}"`;
}

const fields = (value: unknown): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : {});
const list = (value: unknown): Part[] => (Array.isArray(value) ? (value as Part[]) : []);
