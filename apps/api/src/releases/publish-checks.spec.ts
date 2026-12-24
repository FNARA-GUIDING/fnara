import type { ArticleBlock, FlowType, GuideDraft } from '@fnara/contracts';
import { STARTERS } from '../guides/starters.js';
import { articleProblems, contentProblems, draftProblems, type LinkTarget } from './publish-checks.js';
import type { LiveContent, LiveGuide } from './release-builder.js';

function problems<T extends FlowType>(type: T, change: (draft: GuideDraft<T>) => void = () => undefined, targets: Record<string, LinkTarget> = {}) {
  const draft = structuredClone(STARTERS[type]) as GuideDraft<T>;
  change(draft);
  return draftProblems(type, draft, new Map(Object.entries(targets)));
}

describe('a draft', () => {
  it.each(['tour', 'checklist', 'announcement', 'survey', 'resource_center'] as const)('is ready as it was made: %s', (type) => {
    expect(problems(type)).toEqual([]);
  });

  it('has an element that is missing, once per element', () => {
    const message = 'The element was not found on the page. Pick it again.';
    expect(problems('hotspot')).toEqual([{ path: 'content.hotspots.0.element', message }]);
    const element = { selectors: [{ kind: 'css' as const, value: '#a' }], grade: 'missing' as const };
    expect(problems('tour', (draft) => (draft.targeting.trigger = { type: 'click', element }))).toEqual([{ path: 'targeting.trigger.element', message }]);
  });

  it('says in words what is empty', () => {
    expect(problems('survey', (draft) => (draft.content.questions = []))).toEqual([{ path: 'content.questions', message: 'Add a question.' }]);
    expect(problems('tour', (draft) => (draft.content.steps[0]!.blocks = []))).toContainEqual({
      path: 'content.steps.0.blocks',
      message: 'This is empty. Add a text, a picture or a button.',
    });
    expect(problems('checklist', (draft) => (draft.content.title = ' '))).toEqual([{ path: 'content.title', message: 'Must not be empty' }]);
  });

  it.each([
    [undefined, /was deleted/],
    ['draft', /"Other", which is not published/],
    ['archived', /"Other", which is archived/],
    ['published', undefined],
    ['paused', undefined],
  ] as const)('links to a guide that is %s', (stage, message) => {
    const found = problems(
      'checklist',
      (draft) => (draft.content.items[0]!.action = { type: 'start_flow', flowId: 'other' }),
      stage && { other: { name: 'Other', stage } },
    );
    expect(found).toEqual(message ? [{ path: 'content.items.0.action.flowId', message: expect.stringMatching(message) as string }] : []);
  });
});

describe('guides together', () => {
  const guide = <T extends FlowType>(id: string, type: T, change: (body: GuideDraft<T>) => void = () => undefined): LiveGuide => {
    const body = structuredClone(STARTERS[type]) as GuideDraft<T>;
    change(body);
    return { id, name: id.toUpperCase(), type, version: 1, body: body as unknown as GuideDraft, translations: {} };
  };
  const waitsFor = (flowId: string) => (body: GuideDraft<'checklist'>) => void (body.content.items[0]!.doneWhen = { type: 'flow_completed', flowId });
  const together = (guides: LiveGuide[], changed: string[]) =>
    contentProblems({ theme: { accentColor: '#000000', fontFamily: 'Inter', radius: 0 }, maxPerDay: null, hoursBetween: null, languages: [], guides, updates: [], articles: [], collections: [] } satisfies LiveContent, changed);

  it('are fine, also with a link to a paused one', () => {
    expect(together([guide('a', 'tour'), guide('b', 'checklist', waitsFor('paused'))], ['a'])).toEqual([]);
  });

  it('hold one resource center: the new one is refused, and nothing else', () => {
    expect(together([guide('old', 'resource_center'), guide('new', 'resource_center'), guide('tour', 'tour')], ['new', 'tour'])).toEqual([
      { itemId: 'new', name: 'NEW', problems: [{ path: '', message: 'Only one resource center can be live, and "OLD" is one too. Pause one of them.' }] },
    ]);
  });

  it('name the live guide that the change would break', () => {
    const endless = guide('tour', 'tour', (body) => {
      const button = body.content.steps[0]!.blocks.at(-1)!;
      if (button.type === 'button') button.action = { type: 'close' };
    });
    expect(together([endless, guide('list', 'checklist', waitsFor('tour'))], ['tour'])).toEqual([
      { itemId: 'list', name: 'LIST', problems: [{ path: 'content.items.0.doneWhen.flowId', message: expect.stringContaining('never be completed') as string }] },
    ]);
  });
});

describe('an article or an update', () => {
  const html = (value: string) => ({ type: 'html', id: 'text', html: value });
  it('says what is missing', () => {
    expect(draftProblems('article', { title: ' ', summary: '', blocks: [] }, new Map())).toEqual([
      { path: 'title', message: 'Must not be empty' },
      { path: 'blocks', message: 'This is empty. Add a text, a picture or a button.' },
    ]);
    expect(draftProblems('article', { title: 'A', summary: '', blocks: [html('<p><br /></p>')] }, new Map())).toEqual([{ path: 'blocks.0.html', message: 'Must not be empty' }]);
    expect(draftProblems('update', { title: 'A', summary: '', blocks: [{ type: 'video', id: 'v', url: 'https://vimeo.com/1' }] }, new Map())).toEqual([{ path: 'blocks.0.url', message: 'Use the address of a YouTube video' }]);
  });

  it('names a wrong translation, which would stop the build', () => {
    const version = { id: 'v', itemId: 'a', body: { title: 'A', summary: '', blocks: [html('<p>a</p>') as ArticleBlock] }, translations: {} };
    expect(articleProblems(version)).toEqual([]);
    expect(articleProblems({ ...version, translations: { fr: { 'articles.items.a.title': 'x'.repeat(201) } } })).toMatchObject([{ path: 'title', message: expect.stringMatching(/^A translation is wrong/) as string }]);
  });
});
