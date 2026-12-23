import { describe, expect, it } from 'vitest';
import release from '../../fixtures/release.json' with { type: 'json' };
import type { FlowType } from '../flows.js';
import { checkGuideDraft, finishedGuideSchemas } from './index.js';

const flows = release.flows.map(({ type, targeting, content }) => ({ type: type as FlowType, draft: { targeting, content } }));
const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 1 };
const step = {
  id: 'one',
  blocks: [{ type: 'heading', id: 'title', text: 'Hi' }, { type: 'button', id: 'next', label: 'Next', style: 'primary', action: { type: 'next' } }] as unknown[],
  placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait',
};
const tour = (steps: unknown[], change: object = {}) => ({ targeting: { ...targeting, ...change }, content: { steps, showProgress: true, showBack: true } });
const paths = (draft: unknown) => checkGuideDraft('tour', draft).map((p) => p.path.join('.'));

describe('a guide draft', () => {
  it.each(flows)('accepts a finished $type', ({ type, draft }) => {
    expect(finishedGuideSchemas[type].safeParse(draft).success).toBe(true);
    expect(checkGuideDraft(type, draft)).toEqual([]);
  });

  it.each<[string, unknown]>([
    ['no steps', tour([])],
    ['no blocks', tour([{ ...step, blocks: [] }])],
    ['an empty text', tour([{ ...step, blocks: [{ type: 'text', id: 'a', text: '' }] }])],
    ['no way on', tour([{ ...step, blocks: [{ type: 'text', id: 'a', text: 'Hi' }] }])],
    ['half an address', tour([{ ...step, blocks: [{ type: 'image', id: 'a', url: 'https:/', alt: '' }] }])],
    ['no guide chosen', tour([{ ...step, blocks: [{ type: 'button', id: 'a', label: 'Go', style: 'primary', action: { type: 'start_flow', flowId: '' } }] }])],
    ['an element that is not picked', tour([{ ...step, placement: 'auto', element: { selectors: [], grade: 'missing' } }])],
    ['a rule without a value', tour([step], { people: { match: 'all', rules: [{ trait: '', op: 'is', value: '' }] } })],
    ['an end before the start', tour([step], { startsAt: '2026-02-01T00:00:00Z', endsAt: '2026-01-01T00:00:00Z' })],
  ])('may be unfinished: %s', (_, draft) => {
    expect(finishedGuideSchemas.tour.safeParse(draft).success).toBe(false);
    expect(paths(draft)).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ['nothing', undefined, ''],
    ['an unknown field', { ...tour([step]), note: 'x' }, ''],
    ['the content of another type', { targeting, content: { questions: [], thankYou: '' } }, 'content.steps'],
    ['an unknown block', tour([{ ...step, blocks: [{ type: 'html', id: 'a' }] }]), 'content.steps.0.blocks.0.type'],
    ['a wrong value', tour([{ ...step, size: 'huge' }]), 'content.steps.0.size'],
    ['a negative number', tour([step], { delaySeconds: -1 }), 'targeting.delaySeconds'],
    ['a rule value of the wrong kind', tour([step], { people: { match: 'all', rules: [{ trait: 'a', op: 'is', value: {} }] } }), 'targeting.people.rules.0.value'],
    ['a text that is too long', tour([{ ...step, blocks: [{ type: 'text', id: 'a', text: 'x'.repeat(4001) }] }]), 'content.steps.0.blocks.0.text'],
    ['too many steps', tour(Array.from({ length: 51 }, (_, i) => ({ ...step, id: `s${i}` }))), 'content.steps'],
    ['an id with a dot', tour([{ ...step, id: 'a.b' }]), 'content.steps.0.id'],
    ['the same id twice', tour([step, step]), 'content.steps'],
  ])('refuses %s', (_, draft, path) => {
    expect(paths(draft)).toContain(path);
  });
});
