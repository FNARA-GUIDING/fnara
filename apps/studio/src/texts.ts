/** The words of the studio. English, like the dashboard. */
import type { ElementTarget, StudioGuide } from '@fnara/contracts';
import { attribute, isGeneratedId, nameOf, read, roleOf } from '@fnara/ui-primitives';
import type { DraftParts } from './draft.js';
import type { SaveResult, State } from './session.js';

/** A warning shows when this much time is left. */
export const WARN_MINUTES = 5;

const AGAIN = 'Open the guide in the dashboard and choose “Open on your site” again.';

export const MESSAGES: Record<Exclude<State['name'], 'active'>, string> = {
  connecting: 'Opening the studio…',
  bad_link: `This link does not work. It was used already, has expired, or was made for another website. ${AGAIN}`,
  ended: `This session has ended: its time ran out, it was ended, or you no longer have access to the guide. ${AGAIN}`,
  // The browser does not tell a website that was refused from an API that is away.
  unreachable: 'Cannot reach Fnara. Check your connection and try again. It looks the same when this website is not among the allowed websites of the workspace.',
  not_set_up: 'The studio cannot start: the Fnara snippet on this website has no apiUrl.',
  ending: 'Ending the session…',
  not_ended: 'Fnara did not answer, so the session has not ended. Try again, or close the studio: the session then runs out by itself, and guides come back with the next page load.',
  left: 'The studio is closed. Guides come back with the next page load.',
  left_older: 'Closed. The studio session that this tab had before goes on with the next page load.',
};

export const minutesLeft = (endsAt: number) => Math.max(0, Math.ceil((endsAt - Date.now()) / 60_000));

export const timeLeft = (minutes: number) => (minutes > 1 ? `${minutes} minutes left` : 'Less than a minute left');

export const warning = (minutes: number) =>
  `This session ends ${minutes > 1 ? `in ${minutes} minutes` : 'in less than a minute'}. After that, open a new link from the dashboard.`;

const numbered = (name: string, list: { id: string }[] | undefined, id: string) => {
  const at = list?.findIndex((part) => part.id === id) ?? -1;
  return at < 0 ? `A ${name.toLowerCase()} that was removed` : `${name} ${at + 1}`;
};

/** What the element of this session is for. */
export function purpose({ guide, slot }: StudioGuide): string {
  const { content } = guide.draft as DraftParts;
  if (slot.kind === 'trigger') return 'The element that starts this guide';
  if (slot.kind === 'hotspot') return `${numbered('Hotspot', content?.hotspots, slot.hotspotId)}: where it sits`;
  if (slot.kind === 'item') {
    const title = content?.items?.find(({ id }) => id === slot.itemId)?.title;
    return `Checklist item${title ? ` “${title}”` : ''}: the element that completes it`;
  }
  const use = { element: 'the element it points at', reveal: 'the element to open first', skipWhen: 'the element that decides whether to skip it' };
  return `${numbered('Step', content?.steps, slot.stepId)}: ${use[slot.field]}`;
}

/** Words about picking an element. */
export const PICK = {
  browse: 'Use the page as usual. To pick without moving the mouse, for example in an open menu, press Alt+Shift+P.',
  pick: 'Click the element. Or use the arrow keys and press Enter. Escape cancels.',
  pickElement: 'Pick element',
  previous: 'Previous',
  next: 'Next',
  parent: 'Parent',
  child: 'Child',
  choose: 'Choose',
  published: 'Published words',
  cancel: 'Cancel',
  save: 'Save',
  saving: 'Saving…',
  again: 'Pick again',
  up: 'Up to the parent',
  barUp: 'Move bar up',
  barDown: 'Move bar down',
  noPrevious: 'There is no element before this one.',
  noNext: 'There is no element after this one.',
  noParent: 'This element has no parent that can be picked.',
  noChild: 'There is no element inside this one.',
  chosen: (element: string) => `Chosen: ${element}`,
  keys: 'Press Enter to save. Escape cancels.',
  frame: 'This is a frame. What is inside it cannot be picked, only the frame as a whole.',
  closed: 'If this part hides what is inside it, only the whole of it can be picked.',
  gone: 'The outlined element is gone from the page. Point at another one, or press an arrow key.',
  chosenGone: 'The element you chose is no longer shown on the page. Saving keeps it as it was found when you chose it.',
  saved: 'Saved to the draft of the guide. People see it after the guide is published in the dashboard.',
};

export const SAVE_MESSAGES: Record<Exclude<SaveResult, 'saved' | 'over'>, string> = {
  invalid: 'Not saved: Fnara did not accept this element. Pick another one.',
  conflict: 'Not saved: what this element was for was removed or changed, maybe by a teammate. Open the studio again from the dashboard.',
  not_saved: 'Not saved: Fnara did not get it. Press Save to try again.',
  unreachable: 'Fnara did not answer, so it may not be saved.',
};

/** A mark in a CSS selector of the finder, with its value. */
const MARK = /\[(?:aria-label|id|name|data-testid)="((?:[^"\\]|\\.)*)"\]/g;

/**
 * The words of the page that are written into the selectors: by name, by text, and by each mark, as also an id or a test
 * id can hold the name of a person.
 */
function pageWords({ selectors }: ElementTarget): string[] {
  const words = selectors.flatMap((s) => {
    if (s.kind === 'role') return s.name ? [s.name] : [];
    if (s.kind === 'text' || s.kind === 'testid') return [s.value];
    return [...s.value.matchAll(MARK)].map((m) => m[1]!.replace(/\\(.)/g, '$1'));
  });
  return [...new Set(words)];
}

/** Says which words of the page a pick would publish, as they can name a person. */
export function textWarning(target: ElementTarget): string {
  // Whole, however long: a name at the end of a text is published like the rest.
  const words = pageWords(target).map((word) => `“${word}”`);
  return words.length
    ? `Published with the guide: ${words.join(', ')}. Pick something else if it names a person.`
    : '';
}

/** Why the finder's first selector has its grade. */
export function gradeText({ grade, selectors }: ElementTarget): string {
  const first = selectors[0];
  if (grade === 'missing' || !first) {
    return 'Cannot be found again: nothing tells it apart from the rest of the page, so it cannot be saved. Pick another element or its parent, or ask a developer to add a data-testid to it.';
  }
  if (grade === 'fragile') {
    return 'Fragile: it is found only by where it sits in the page, so a change of the layout can lose it. You can save it. A developer can make it stable by adding a data-testid.';
  }
  if (grade === 'stable') {
    const mark = first.kind === 'testid' ? 'test id' : first.value.includes('[name=') ? 'name' : first.value.includes('[aria-label=') ? 'label' : 'id';
    return `Stable: it has a ${mark} of its own, which is unlikely to change.`;
  }
  const by = first.kind === 'role' ? 'what it is and what it is called' : 'its text';
  return `Good: it is found by ${by}. A change of that text, also a translation, can lose it.`;
}

const KINDS: Record<string, string> = {
  button: 'Button', link: 'Link', textbox: 'Text field', searchbox: 'Search field', checkbox: 'Checkbox', radio: 'Radio button',
  combobox: 'List box', listbox: 'List box', heading: 'Heading', img: 'Picture', navigation: 'Navigation', main: 'Main area',
  menu: 'Menu', menuitem: 'Menu item', tab: 'Tab', dialog: 'Dialog', switch: 'Switch', option: 'Option', list: 'List', listitem: 'List item',
  p: 'Paragraph', ul: 'List', ol: 'List', li: 'List item', table: 'Table', form: 'Form', iframe: 'Frame', svg: 'Drawing', span: 'Text',
  div: 'Area', section: 'Section', header: 'Header', footer: 'Footer', label: 'Label', input: 'Field', aside: 'Side area',
};
const MAX_NAME = 40;
/** Past this many elements inside, only a label names the element: reading all its text would hold the page up. */
const MAX_READ = 100;

const short = (words: string) => (words.length > MAX_NAME ? `${words.slice(0, MAX_NAME)}…` : words);

/** Then its text is not read, as that would hold the page up. */
const isLarge = (element: Element) => Element.prototype.getElementsByTagName.call(element, '*').length > MAX_READ;

/**
 * What an element rendered in the place of the chosen one must share with it, as a look-alike is not the chosen one:
 * the kind and the whole name, or for a large or nameless element the marks of its own, without an id that looks
 * generated. Nothing when it has neither, and then no element is equal to it.
 */
export function identity(element: Element): string | undefined {
  const name = isLarge(element) ? '' : nameOf(element);
  const id = attribute(element, 'id');
  const own = [attribute(element, 'aria-label'), id && !isGeneratedId(id) ? id : null, attribute(element, 'data-testid')];
  const marks = name ? [name] : own;
  return marks.some(Boolean) ? JSON.stringify([roleOf(element) ?? read(element, 'localName'), !!name, ...marks]) : undefined;
}

/** An element in words, such as `Button “New project”`. Its name never holds what a person typed. */
export function describeInWords(element: Element): string {
  const kind = KINDS[roleOf(element) ?? ''] ?? KINDS[read(element, 'localName')] ?? 'Element';
  const name = isLarge(element) ? attribute(element, 'aria-label') : nameOf(element);
  return name ? `${kind} “${short(name)}”` : kind;
}
