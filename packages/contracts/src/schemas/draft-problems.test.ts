import { describe, expect, it } from 'vitest';
import { draftProblems, stepDraftProblems, type LinkTarget } from './draft-problems.js';

const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const lost = { selectors: [{ kind: 'css', value: '#a' }], grade: 'missing' };
const next = { type: 'button', id: 'next', label: 'Next', style: 'primary', action: { type: 'next' } };
const step = { id: 'one', placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait', blocks: [next] };
const tour = (more: Record<string, unknown> = {}, trigger: unknown = targeting.trigger) => ({
  targeting: { ...targeting, trigger },
  content: { showProgress: true, showBack: true, steps: [{ ...step, ...more }] },
});
const none = new Map<string, LinkTarget>();
const found = 'The element was not found on the page. Pick it again.';
const unchosen = 'No element is chosen yet.';

describe('a draft', () => {
  it('that is finished has no problem', () => {
    expect(draftProblems('tour', tour(), none)).toEqual([]);
    expect(stepDraftProblems(step, none)).toEqual([]);
  });

  it('has an element that was picked and is lost, once per element', () => {
    expect(draftProblems('tour', tour({ element: lost }), none)).toEqual([{ path: 'content.steps.0.element', message: found }]);
    expect(draftProblems('tour', tour({}, { type: 'click', element: lost }), none)).toEqual([{ path: 'targeting.trigger.element', message: found }]);
  });

  it.each([
    { selectors: [], grade: 'missing' },
    { selectors: [{ kind: 'css', value: '' }], grade: 'fragile' },
    { selectors: [{ kind: 'text', value: '  ' }], grade: 'fragile' },
  ])('has an element that was never filled in, once: %o', (element) => {
    expect(draftProblems('tour', tour({ element }), none)).toEqual([{ path: 'content.steps.0.element', message: unchosen }]);
    expect(draftProblems('tour', tour({}, { type: 'click', element }), none)).toEqual([{ path: 'targeting.trigger.element', message: unchosen }]);
  });

  it('says in words what is empty', () => {
    expect(draftProblems('tour', { ...tour(), content: { showProgress: true, showBack: true, steps: [] } }, none)).toEqual([{ path: 'content.steps', message: 'Add a step.' }]);
    expect(stepDraftProblems({ ...step, blocks: [] })).toContainEqual({ path: 'blocks', message: 'This is empty. Add a text, a picture or a button.' });
    expect(stepDraftProblems({ ...step, blocks: [{ type: 'heading', id: 't', text: ' ' }, next] })).toEqual([{ path: 'blocks.0.text', message: 'Must not be empty' }]);
  });

  it.each([
    [undefined, /was deleted/],
    ['draft', /"Other", which is not published/],
    ['archived', /"Other", which is archived/],
    ['published', undefined],
    ['paused', undefined],
  ] as const)('links to a guide that is %s', (stage, message) => {
    const link = { ...step, blocks: [next, { ...next, id: 'go', action: { type: 'start_flow', flowId: 'other' } }] };
    const targets = new Map<string, LinkTarget>(stage ? [['other', { name: 'Other', stage }]] : []);
    expect(stepDraftProblems(link, targets)).toEqual(message ? [{ path: 'blocks.1.action.flowId', message: expect.stringMatching(message) as string }] : []);
    // While the guides are not known.
    expect(stepDraftProblems(link)).toEqual([]);
  });
});

describe('an article or an update', () => {
  const html = (value: string) => ({ type: 'html', id: 'text', html: value });
  it('says what is missing', () => {
    expect(draftProblems('article', { title: ' ', summary: '', blocks: [] }, none)).toEqual([
      { path: 'title', message: 'Must not be empty' },
      { path: 'blocks', message: 'This is empty. Add a text, a picture or a button.' },
    ]);
    expect(draftProblems('article', { title: 'A', summary: '', blocks: [html('<p><br /></p>')] }, none)).toEqual([{ path: 'blocks.0.html', message: 'Must not be empty' }]);
    expect(draftProblems('update', { title: 'A', summary: '', blocks: [{ type: 'video', id: 'v', url: 'https://vimeo.com/1' }] }, none)).toEqual([{ path: 'blocks.0.url', message: 'Use the address of a YouTube video' }]);
  });
});
