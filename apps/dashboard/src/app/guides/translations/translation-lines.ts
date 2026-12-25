import type { FlowType, TranslatedLine } from '@fnara/contracts';
import { textsOf } from '@fnara/contracts/schemas';

/** A text of the guide or update that can be translated. */
export interface SourceLine {
  /** As in `Translation` of the contracts. */
  key: string;
  /** What it is, such as `Title`. */
  label: string;
  text: string;
}

export interface LineGroup {
  /** Such as `Step 2`. */
  name: string;
  lines: SourceLine[];
}

/** The list that makes up a guide, and what one of it is called. An announcement has none. */
const PARTS: Record<FlowType, { list: string; one: string } | undefined> = {
  tour: { list: 'steps', one: 'Step' },
  checklist: { list: 'items', one: 'Item' },
  hotspot: { list: 'hotspots', one: 'Hotspot' },
  survey: { list: 'questions', one: 'Question' },
  resource_center: { list: 'sections', one: 'Section' },
  announcement: undefined,
};

const BLOCKS: Record<string, string> = { heading: 'Title', text: 'Text', image: 'Picture description', button: 'Button' };
const FIELDS: Record<string, string> = {
  title: 'Title',
  subtitle: 'Subtitle',
  summary: 'Summary',
  alt: 'Description',
  text: 'Text',
  label: 'Button',
  buttonLabel: 'Button',
  lowLabel: 'Label for the lowest',
  highLabel: 'Label for the highest',
  finishedMessage: 'Message at the end',
  thankYou: 'Thank-you message',
};

type Fields = Record<string, unknown> & { id?: string; type?: string };

/** Every text of a guide in the order people read it, step by step. A draft can lack anything. */
export function linesOf(type: FlowType, id: string, draft: { content?: object }): LineGroup[] {
  const at = `flows.${id}.content`;
  const { [PARTS[type]?.list ?? '']: list, ...whole } = (draft.content ?? {}) as Record<string, Fields[] | undefined>;
  const groups = (list ?? []).map((part, i) => ({ name: `${PARTS[type]!.one} ${i + 1}`, lines: linesIn(part, `${at}.${PARTS[type]!.list}.${part.id}`, type) }));
  groups.push({ name: PARTS[type] ? 'Whole guide' : 'Content', lines: linesIn(whole, at, type) });
  return groups.filter(({ lines }) => lines.length > 0);
}

/** The same for a product update. */
export function linesOfUpdate(id: string, draft: object): LineGroup[] {
  const at = `updates.${id}`;
  const { blocks, cover, ...head } = draft as Fields;
  return [
    { name: 'Title and summary', lines: linesIn(head, at) },
    { name: 'Content', lines: linesIn({ blocks }, at) },
    { name: 'Cover picture', lines: linesIn({ cover }, at) },
  ].filter(({ lines }) => lines.length > 0);
}

function linesIn(value: object, at: string, type?: FlowType): SourceLine[] {
  return textsOf(value, at).map(([key, text]) => ({ key, text, label: labelOf(value as Fields, key.slice(at.length + 1).split('.'), type) }));
}

/** `path` leads to the text, with ids in place of list positions. */
function labelOf(part: Fields, path: string[], type?: FlowType): string {
  const field = path.at(-1)!;
  const list = path.at(-3);
  if (list === 'blocks') return BLOCKS[(part['blocks'] as Fields[]).find(({ id }) => id === path.at(-2))!.type!]!;
  if (list === 'options') return 'Choice';
  if (list === 'items') return field === 'title' ? 'Entry' : 'Text of the entry';
  if (type === 'survey' && field === 'title') return 'Question';
  return FIELDS[field] ?? 'Text';
}

/** `outdated`: the text of the guide changed after it was translated. */
export type LineState = 'missing' | 'outdated' | 'done';

export function stateOf({ text }: SourceLine, line: TranslatedLine | undefined): LineState {
  if (!line || !/\S/.test(line.text)) return 'missing';
  return line.source === text ? 'done' : 'outdated';
}
