import type { ElementGrade, ElementTarget, Selector } from '@fnara/contracts';
import { attribute, read, rootOf } from './dom.js';
import { isOwnHost } from './root-ids.js';

/**
 * `grade` belongs to the selector that matched, so it can be lower than the grade saved with the target.
 * The element may be hidden: whether that matters is up to the caller.
 */
export type FoundElement =
  | { element: Element; grade: Exclude<ElementGrade, 'missing'> }
  | { element: null; grade: 'missing' };

export interface WaitOptions {
  /** Time limit in milliseconds. Must be finite. */
  timeoutMs?: number;
  /** Stops waiting. The result is then `missing`. */
  signal?: AbortSignal;
  doc?: Document;
}

type Root = Document | ShadowRoot;

const MISSING: FoundElement = { element: null, grade: 'missing' };
/** One id or one stable attribute, with an optional tag. Any other CSS depends on classes or structure. */
const STABLE_CSS = /^[\w-]*(#[\w-]+|\[(id|name|aria-label|data-testid)=("([^"\\]|\\.)*"|'([^'\\]|\\.)*')\])$/;
/** Everything inside one of these can be what a person typed or chose. A button that opens a listbox shows the choice. */
const FIELD =
  '[role=textbox],[role=searchbox],[role=combobox],[aria-haspopup=listbox],[contenteditable]:not([contenteditable=false i])';
/** Not shown as text, or holds what a person typed or chose. */
const NO_TEXT = `script,style,noscript,template,title,textarea,select,[role=listbox],${FIELD}`;

const IMPLICIT_ROLES: [role: string, css: string][] = [
  ['button', 'button,summary,input[type=button],input[type=submit],input[type=reset]'],
  ['link', 'a[href]'],
  ['textbox', 'textarea,input:not([type]),input[type=text],input[type=email],input[type=tel],input[type=url]'],
  ['searchbox', 'input[type=search]'],
  ['checkbox', 'input[type=checkbox]'],
  ['radio', 'input[type=radio]'],
  ['combobox', 'select'],
  ['heading', 'h1,h2,h3,h4,h5,h6'],
  ['img', 'img'],
  ['navigation', 'nav'],
  ['main', 'main'],
];
const ANY_ROLE = `[role],${IMPLICIT_ROLES.map(([, css]) => css).join()}`;

const clean = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();

const isElement = (node: Node): node is Element => read(node, 'nodeType') === 1;

/** Not `el.matches`: on a form that can be a field with that name. */
const matchesCss = (el: Element, css: string): boolean => Element.prototype.matches.call(el, css);

const hidesText = (el: Element): boolean => matchesCss(el, NO_TEXT) || read(el as HTMLElement, 'isContentEditable');

/**
 * True for a field and for everything in it, also across shadow roots. Not for the options of a listbox:
 * those are the same for everyone. Asks for the attribute, because `isContentEditable` exists only on HTML elements.
 */
export function inField(el: Element): boolean {
  const nearest = Element.prototype.closest.call(el, `${FIELD},[role=listbox]`);
  if (nearest) return matchesCss(nearest, FIELD);
  const { host } = rootOf(el) as Partial<ShadowRoot>;
  return !!host && inField(host);
}

function rawText(node: Node): string {
  if (!isElement(node)) return node.nodeType === 3 ? (node.nodeValue ?? '') : '';
  if (hidesText(node)) return '';
  return [...read(node, 'childNodes')].map(rawText).join('');
}

/** The text of an element, without anything a person may have typed or chosen in it or around it. */
export function textOf(el: Element): string {
  const text = clean(rawText(el));
  return text && !inField(el) ? text : '';
}

export function roleOf(el: Element): string | undefined {
  return clean(attribute(el, 'role')).split(' ')[0] || IMPLICIT_ROLES.find(([, css]) => matchesCss(el, css))?.[0];
}

/**
 * The labels of every control in this root. Not `control.labels`: after a page change each of those lists
 * walks the whole page again, which takes seconds for a page full of buttons.
 */
function labelsIn(root: Root): Map<Element, Element[]> {
  const labels = new Map<Element, Element[]>();
  for (const label of root.querySelectorAll<HTMLLabelElement>('label')) {
    const { control } = label;
    if (control) labels.set(control, [...(labels.get(control) ?? []), label]);
  }
  return labels;
}

/**
 * A short version of the accessible name rules. Never returns what a person typed into a field.
 * To name many elements, pass the labels of their root, so they are collected once.
 */
export function nameOf(el: Element, labels = labelsIn(rootOf(el))): string {
  const { type, value } = el as HTMLInputElement;
  const labelledBy = clean(attribute(el, 'aria-labelledby'))
    .split(' ')
    .map((id) => {
      const label = id && rootOf(el).getElementById?.(id);
      return label ? textOf(label) : '';
    });
  return (
    clean(labelledBy.join(' ')) ||
    clean(attribute(el, 'aria-label')) ||
    clean(labels.get(el)?.map(textOf).join(' ')) ||
    clean(attribute(el, 'alt')) ||
    (read(el, 'localName') === 'input' && /^(button|submit|reset)$/.test(type) && clean(value)) ||
    textOf(el) ||
    clean(attribute(el, 'title'))
  );
}

/** The document, then every open shadow root and same-origin iframe in it. Skips our own overlays. */
export function searchRoots(root: Root): Root[] {
  const roots = [root];
  for (const el of root.querySelectorAll('*')) {
    if (isOwnHost(el)) continue;
    const inner = read(el, 'shadowRoot') ?? (read(el, 'localName') === 'iframe' && (el as HTMLIFrameElement).contentDocument);
    if (inner) roots.push(...searchRoots(inner));
  }
  return roots;
}

/**
 * The innermost elements whose `textOf` is exactly this text, so a button and the span that fills it count once.
 * Reads every text once, from the inside out, instead of calling `textOf` on each element.
 */
function withText(root: Root, text: string): Element[] {
  const found: Element[] = [];
  /**
   * Same as `rawText`, but `undefined` once the text is too long: then no element around it can match.
   * Also looks inside elements that hide their text, such as a listbox.
   */
  const textUnder = (node: Node): string | undefined => {
    if (node.nodeType === 3) return node.nodeValue ?? '';
    let raw: string | undefined = '';
    let filledByChild = false;
    // Not `node.children`: on a form that can be a field with that name.
    for (const child of read(node, 'childNodes')) {
      const part = textUnder(child);
      raw = raw === undefined || part === undefined ? undefined : raw + part;
      filledByChild ||= isElement(child) && part !== undefined && clean(part) === text;
    }
    if (!isElement(node) || (raw !== '' && hidesText(node))) return '';
    if (raw === undefined || clean(raw).length > text.length) return undefined;
    if (!filledByChild && clean(raw) === text && !inField(node)) found.push(node);
    return raw;
  };
  textUnder(root);
  return found;
}

function matchesIn(root: Root, selector: Selector): Element[] {
  const { kind, value } = selector;
  if (kind === 'text') return withText(root, clean(value));
  if (kind === 'testid') {
    return [...root.querySelectorAll('[data-testid]')].filter((el) => attribute(el, 'data-testid') === value);
  }
  if (kind === 'role') {
    const name = clean(selector.name);
    const withRole = [...root.querySelectorAll(ANY_ROLE)].filter((el) => roleOf(el) === value);
    if (!name || !withRole.length) return withRole;
    const labels = labelsIn(root);
    return withRole.filter((el) => nameOf(el, labels) === name);
  }
  try {
    return [...root.querySelectorAll(value)];
  } catch {
    return []; // Not valid CSS in this browser.
  }
}

/** The element, if exactly one matches in all roots together. Two equal matches count as not found. */
export function onlyMatch(roots: Root[], selector: Selector): Element | undefined {
  const found = roots.flatMap((root) => matchesIn(root, selector));
  return found.length === 1 ? found[0] : undefined;
}

export function gradeOf(selector: Selector): Exclude<ElementGrade, 'missing'> {
  if (selector.kind === 'testid') return 'stable';
  if (selector.kind !== 'css') return 'usable';
  return STABLE_CSS.test(selector.value) ? 'stable' : 'fragile';
}

function findIn(roots: Root[], target: ElementTarget): FoundElement {
  for (const selector of target.selectors) {
    const element = onlyMatch(roots, selector);
    if (element) return { element, grade: gradeOf(selector) };
  }
  return MISSING;
}

/** Looks once. The first selector that matches exactly one element wins. */
export function findElement(target: ElementTarget, doc: Document = document): FoundElement {
  return findIn(searchRoots(doc), target);
}

/**
 * Looks now and again whenever the page changes. A match by a later selector is held back until the
 * time limit unless it is `stable`, because the right element may still be loading.
 * Never rejects or throws: an error while searching counts as `missing`.
 */
export function waitForElement(target: ElementTarget, options: WaitOptions = {}): Promise<FoundElement> {
  const { timeoutMs = 5000, signal, doc = document } = options;
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(MISSING);

    const watched = new Set<Root>();
    const undefinedSeen = new WeakSet<Element>();
    let pending: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    let lastSearchMs = 0;

    /** Joins a burst of changes into one search. The pause grows with the search, so a big page stays responsive. */
    const changed = () => {
      if (!done) pending ??= setTimeout(safely(look), Math.max(50, 5 * lastSearchMs));
    };
    /** Timers run outside the caller, so an error there would reach the page. */
    const safely = (run: () => void) => () => {
      try {
        run();
      } catch {
        finish(MISSING);
      }
    };
    const abort = () => finish(MISSING);
    const observer = new MutationObserver(changed);
    const limit = setTimeout(safely(() => finish(findElement(target, doc))), timeoutMs);
    signal?.addEventListener('abort', abort);

    function finish(result: FoundElement) {
      done = true;
      observer.disconnect();
      clearTimeout(pending);
      clearTimeout(limit);
      watched.forEach((root) => root.removeEventListener('load', changed, true));
      signal?.removeEventListener('abort', abort);
      resolve(result);
    }

    function look() {
      pending = undefined;
      const start = performance.now();
      const roots = searchRoots(doc);
      const found = findIn(roots, target);
      const first = target.selectors[0];
      if (found.grade === 'stable' || (found.element && first && onlyMatch(roots, first))) return finish(found);

      for (const root of roots) {
        if (!watched.has(root)) {
          watched.add(root);
          observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
          root.addEventListener('load', changed, true); // An iframe got a new document.
        }
        // A custom element that is defined later gains its shadow root without a mutation.
        for (const el of root.querySelectorAll(':not(:defined)')) {
          if (undefinedSeen.has(el)) continue;
          undefinedSeen.add(el);
          read(el, 'ownerDocument').defaultView?.customElements.whenDefined(read(el, 'localName')).then(changed, () => {});
        }
      }
      lastSearchMs = performance.now() - start;
    }
    safely(look)();
  });
}
