import type { ArticleBlock, FlowType, GuideDraft } from '@fnara/contracts';
import { draftProblems } from '@fnara/contracts/schemas';
import { STARTERS } from '../guides/starters.js';
import { articleProblems, contentProblems } from './publish-checks.js';
import type { LiveContent, LiveGuide } from './release-builder.js';

describe('a starter', () => {
  it.each(['tour', 'checklist', 'announcement', 'survey', 'resource_center'] as const)('is ready to publish as it was made: %s', (type) => {
    expect(draftProblems(type, STARTERS[type], new Map())).toEqual([]);
  });
  it('asks for the element of a new hotspot', () => {
    expect(draftProblems('hotspot', STARTERS.hotspot, new Map())).toEqual([{ path: 'content.hotspots.0.element', message: 'No element is chosen yet.' }]);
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
  it('names a wrong translation, which would stop the build', () => {
    const version = { id: 'v', itemId: 'a', body: { title: 'A', summary: '', blocks: [html('<p>a</p>') as ArticleBlock] }, translations: {} };
    expect(articleProblems(version)).toEqual([]);
    expect(articleProblems({ ...version, translations: { fr: { 'articles.items.a.title': 'x'.repeat(201) } } })).toMatchObject([{ path: 'title', message: expect.stringMatching(/^A translation is wrong/) as string }]);
  });
});
