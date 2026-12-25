import type { ElementTarget, Selector } from '@fnara/contracts';
import { attribute, read, rootOf } from './dom.js';
import { gradeOf, inField, nameOf, onlyMatch, roleOf, searchRoots, textOf } from './find-element.js';

const MAX_TEXT = 80;
/** Framework counters and random ids: `mat-input-4`, `ember12`, `:r1:`, `_r_a_`, uuids. */
const GENERATED_ID = /\d|[:«»]|_r_/;
/** An id that can be another one after the next render, so it says nothing about which element this is. */
export const isGeneratedId = (id: string) => GENERATED_ID.test(id);
/** Names are written by hand more often, so `address2` is fine but `radio-group-5` and `items[0]` are not. */
const GENERATED_NAME = /(^|[^a-z])\d|\d{3}|[:«»]|_r_/i;

const quoted = (attribute: string, value: string) => `[${attribute}="${value.replace(/["\\]/g, '\\$&')}"]`;

/** Selectors on one stable attribute, best first. */
function byAttribute(el: Element): Selector[] {
  const id = attribute(el, 'id'); // On a form, `el.id` can be a field with that name.
  const name = attribute(el, 'name');
  const label = attribute(el, 'aria-label');
  const testid = attribute(el, 'data-testid');
  const selectors: Selector[] = testid ? [{ kind: 'testid', value: testid }] : [];
  if (id && !isGeneratedId(id)) selectors.push({ kind: 'css', value: quoted('id', id) });
  if (name && !GENERATED_NAME.test(name)) selectors.push({ kind: 'css', value: read(el, 'localName') + quoted('name', name) });
  // A number in a label is usually a count, and changes.
  if (label && !/\d/.test(label)) selectors.push({ kind: 'css', value: quoted('aria-label', label) });
  return selectors;
}

/**
 * Tags from the nearest ancestor with a stable attribute, or from the top. No positions: after a
 * reorder, `:nth-child(2)` finds a different element without anyone noticing.
 */
function byStructure(el: Element): Selector {
  const steps = [read(el, 'localName')];
  for (let parent = read(el, 'parentElement'); parent; parent = read(parent, 'parentElement')) {
    const anchor = byAttribute(parent)[0];
    if (anchor) {
      steps.unshift(anchor.kind === 'testid' ? quoted('data-testid', anchor.value) : anchor.value);
      break;
    }
    steps.unshift(read(parent, 'localName'));
  }
  return { kind: 'css', value: steps.join(' > ') };
}

/**
 * Writes ranked selectors for an element someone picked. Studio only.
 * Each one was checked to find this element and no other. When nothing does, the grade is `missing`
 * and there are no selectors: such a target cannot be saved.
 */
export function describeElement(el: Element, doc: Document = document): ElementTarget {
  const candidates = byAttribute(el);
  const around = read(el, 'parentElement') ?? (rootOf(el) as Partial<ShadowRoot>).host;
  // In a field, the picture or title of a chosen option names it as much as its text does.
  const role = around && inField(around) ? undefined : roleOf(el);
  const name = nameOf(el);
  const text = textOf(el);
  if (role && name && name.length <= MAX_TEXT) candidates.push({ kind: 'role', value: role, name });
  if (text && text.length <= MAX_TEXT) candidates.push({ kind: 'text', value: text });
  candidates.push(byStructure(el));

  const roots = searchRoots(doc);
  const selectors = candidates.filter((s) => s.value.length <= 1000 && onlyMatch(roots, s) === el);
  return { selectors, grade: selectors[0] ? gradeOf(selectors[0]) : 'missing' };
}
